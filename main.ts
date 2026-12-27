import { FileSystemAdapter, MarkdownView, Notice, Plugin, TFile } from "obsidian";
import { chmodSync, statSync } from "fs";

const OWNER_WRITE = 0o200;
const ALL_WRITE = 0o222;
const PERMISSION_BITS = 0o7777;

// Undocumented Obsidian API: rewrites links in every note listed in `updates`
// after a file or heading is renamed.
type UpdateInternalLinks = (updates: { keys(): Iterable<string> }) => Promise<void>;

function getMode(filePath: string): number {
  return statSync(filePath).mode & PERMISSION_BITS;
}

function isLocked(filePath: string): boolean {
  try {
    return (getMode(filePath) & OWNER_WRITE) === 0;
  } catch {
    return false;
  }
}

// chmod goes through fs rather than a shell: note names may contain
// characters such as $(...) or backticks that a shell would execute.
function lockFile(filePath: string): void {
  chmodSync(filePath, getMode(filePath) & ~ALL_WRITE);
}

function unlockFile(filePath: string): void {
  chmodSync(filePath, getMode(filePath) | OWNER_WRITE);
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export default class NoteLockPlugin extends Plugin {
  private statusBarItem: HTMLElement;
  private toggling = false;
  private switchingViews = new WeakSet<MarkdownView>();

  async onload() {
    if (process.platform !== "darwin") {
      new Notice("Note Lock: macOS에서만 사용할 수 있습니다.");
      return;
    }

    this.statusBarItem = this.addStatusBarItem();
    this.statusBarItem.addClass("obsidian-note-lock-status-bar");
    this.registerDomEvent(this.statusBarItem, "click", () => void this.toggleLock());

    this.addCommand({
      id: "toggle-obsidian-note-lock",
      name: "Toggle note lock",
      callback: () => void this.toggleLock(),
    });

    const refresh = () => {
      this.updateStatusBar();
      this.enforceReadingView();
    };
    this.registerEvent(this.app.workspace.on("active-leaf-change", refresh));
    this.registerEvent(this.app.workspace.on("layout-change", refresh));
    this.app.workspace.onLayoutReady(refresh);

    this.patchLinkUpdates();
  }

  private getFullPath(vaultPath: string): string | null {
    const { adapter } = this.app.vault;
    return adapter instanceof FileSystemAdapter ? adapter.getFullPath(vaultPath) : null;
  }

  private getActiveFilePath(): string | null {
    const file = this.app.workspace.getActiveViewOfType(MarkdownView)?.file;
    return file ? this.getFullPath(file.path) : null;
  }

  private getMarkdownViews(): MarkdownView[] {
    return this.app.workspace
      .getLeavesOfType("markdown")
      .map((leaf) => leaf.view)
      .filter((view): view is MarkdownView => view instanceof MarkdownView);
  }

  private async toggleLock(): Promise<void> {
    if (this.toggling) return;

    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    const file = view?.file;
    const filePath = file ? this.getFullPath(file.path) : null;
    if (!view || !file || !filePath) {
      new Notice("Note Lock: 열려 있는 노트가 없습니다.");
      return;
    }

    this.toggling = true;
    try {
      if (isLocked(filePath)) {
        unlockFile(filePath);
        new Notice("🔓 노트 잠금을 해제했습니다.");
        await this.setViewMode(view, "source");
      } else {
        // Must happen before chmod: once locked, unsaved edits cannot be written.
        await this.saveAndShowReadingView(file);
        lockFile(filePath);
        new Notice("🔒 노트를 잠갔습니다.");
      }
    } catch (err) {
      new Notice(`Note Lock: 오류 — ${errorMessage(err)}`);
    } finally {
      this.toggling = false;
      this.updateStatusBar();
    }
  }

  private async saveAndShowReadingView(file: TFile): Promise<void> {
    for (const view of this.getMarkdownViews()) {
      if (view.file !== file) continue;
      await this.setViewMode(view, "preview");
      await view.save();
    }
  }

  private async setViewMode(view: MarkdownView, mode: "source" | "preview"): Promise<void> {
    if (view.getMode() === mode) return;
    await view.setState({ ...view.getState(), mode }, { history: false });
  }

  private updateStatusBar(): void {
    const filePath = this.getActiveFilePath();
    const locked = filePath !== null && isLocked(filePath);

    this.statusBarItem.toggle(filePath !== null);
    this.statusBarItem.setText(locked ? "🔒 Locked" : "🔓 Unlocked");
    this.statusBarItem.toggleClass("is-locked", locked);
    this.statusBarItem.toggleClass("is-unlocked", !locked);
  }

  // Keeps every pane showing a locked note out of editing mode
  private enforceReadingView(): void {
    for (const view of this.getMarkdownViews()) {
      if (!view.file || view.getMode() === "preview" || this.switchingViews.has(view)) continue;

      const filePath = this.getFullPath(view.file.path);
      if (!filePath || !isLocked(filePath)) continue;

      this.switchingViews.add(view);
      new Notice("🔒 이 노트는 잠겨 있습니다. 먼저 잠금을 해제하세요.");
      this.setViewMode(view, "preview")
        .catch((err) => new Notice(`Note Lock: 오류 — ${errorMessage(err)}`))
        .finally(() => this.switchingViews.delete(view));
    }
  }

  // Obsidian rewrites links one note at a time and stops at the first write
  // error, so a single locked note would also leave unlocked notes with broken
  // links. Unlock the affected notes just while Obsidian rewrites their links.
  private patchLinkUpdates(): void {
    const cache = this.app.metadataCache as unknown as {
      updateInternalLinks?: UpdateInternalLinks;
    };
    const original = cache.updateInternalLinks;
    if (typeof original !== "function") {
      console.warn("Note Lock: updateInternalLinks not found; links in locked notes will not be updated.");
      return;
    }

    const wasOwnProperty = Object.prototype.hasOwnProperty.call(cache, "updateInternalLinks");
    let active = true;
    // Runs are serialized so that one cannot re-lock a note another is writing.
    let queue: Promise<unknown> = Promise.resolve();

    const patched: UpdateInternalLinks = (updates) => {
      const run = async () => {
        if (!active) return original.call(cache, updates);
        const relock = this.unlockTemporarily(Array.from(updates.keys()));
        try {
          await original.call(cache, updates);
        } finally {
          relock();
        }
      };
      const result = queue.then(run, run);
      queue = result;
      return result;
    };

    cache.updateInternalLinks = patched;
    this.register(() => {
      active = false;
      // If another plugin patched on top of us, stay as a pass-through.
      if (cache.updateInternalLinks !== patched) return;
      if (wasOwnProperty) cache.updateInternalLinks = original;
      else delete cache.updateInternalLinks;
    });
  }

  private unlockTemporarily(vaultPaths: string[]): () => void {
    const originalModes = new Map<string, number>();

    for (const vaultPath of vaultPaths) {
      const filePath = this.getFullPath(vaultPath);
      if (!filePath || !isLocked(filePath)) continue;
      try {
        const mode = getMode(filePath);
        unlockFile(filePath);
        originalModes.set(filePath, mode);
      } catch (err) {
        new Notice(`Note Lock: 링크 갱신을 위해 잠금을 풀지 못했습니다 (${vaultPath}) — ${errorMessage(err)}`);
      }
    }

    return () => {
      for (const [filePath, mode] of originalModes) {
        try {
          chmodSync(filePath, mode);
        } catch (err) {
          new Notice(`Note Lock: 다시 잠그지 못했습니다 — ${errorMessage(err)}`, 0);
        }
      }
    };
  }
}
