var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// main.ts
var main_exports = {};
__export(main_exports, {
  default: () => NoteLockPlugin
});
module.exports = __toCommonJS(main_exports);
var import_obsidian = require("obsidian");
var import_fs = require("fs");
var OWNER_WRITE = 128;
var ALL_WRITE = 146;
var PERMISSION_BITS = 4095;
function getMode(filePath) {
  return (0, import_fs.statSync)(filePath).mode & PERMISSION_BITS;
}
function isLocked(filePath) {
  try {
    return (getMode(filePath) & OWNER_WRITE) === 0;
  } catch (e) {
    return false;
  }
}
function lockFile(filePath) {
  (0, import_fs.chmodSync)(filePath, getMode(filePath) & ~ALL_WRITE);
}
function unlockFile(filePath) {
  (0, import_fs.chmodSync)(filePath, getMode(filePath) | OWNER_WRITE);
}
function errorMessage(err) {
  return err instanceof Error ? err.message : String(err);
}
var NoteLockPlugin = class extends import_obsidian.Plugin {
  constructor() {
    super(...arguments);
    this.toggling = false;
    this.switchingViews = /* @__PURE__ */ new WeakSet();
  }
  async onload() {
    if (process.platform !== "darwin") {
      new import_obsidian.Notice("Note Lock: macOS\uC5D0\uC11C\uB9CC \uC0AC\uC6A9\uD560 \uC218 \uC788\uC2B5\uB2C8\uB2E4.");
      return;
    }
    this.statusBarItem = this.addStatusBarItem();
    this.statusBarItem.addClass("obsidian-note-lock-status-bar");
    this.registerDomEvent(this.statusBarItem, "click", () => void this.toggleLock());
    this.addCommand({
      id: "toggle-obsidian-note-lock",
      name: "Toggle note lock",
      callback: () => void this.toggleLock()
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
  getFullPath(vaultPath) {
    const { adapter } = this.app.vault;
    return adapter instanceof import_obsidian.FileSystemAdapter ? adapter.getFullPath(vaultPath) : null;
  }
  getActiveFilePath() {
    var _a;
    const file = (_a = this.app.workspace.getActiveViewOfType(import_obsidian.MarkdownView)) == null ? void 0 : _a.file;
    return file ? this.getFullPath(file.path) : null;
  }
  getMarkdownViews() {
    return this.app.workspace.getLeavesOfType("markdown").map((leaf) => leaf.view).filter((view) => view instanceof import_obsidian.MarkdownView);
  }
  async toggleLock() {
    if (this.toggling) return;
    const view = this.app.workspace.getActiveViewOfType(import_obsidian.MarkdownView);
    const file = view == null ? void 0 : view.file;
    const filePath = file ? this.getFullPath(file.path) : null;
    if (!view || !file || !filePath) {
      new import_obsidian.Notice("Note Lock: \uC5F4\uB824 \uC788\uB294 \uB178\uD2B8\uAC00 \uC5C6\uC2B5\uB2C8\uB2E4.");
      return;
    }
    this.toggling = true;
    try {
      if (isLocked(filePath)) {
        unlockFile(filePath);
        new import_obsidian.Notice("\u{1F513} \uB178\uD2B8 \uC7A0\uAE08\uC744 \uD574\uC81C\uD588\uC2B5\uB2C8\uB2E4.");
        await this.setViewMode(view, "source");
      } else {
        await this.saveAndShowReadingView(file);
        lockFile(filePath);
        new import_obsidian.Notice("\u{1F512} \uB178\uD2B8\uB97C \uC7A0\uAC14\uC2B5\uB2C8\uB2E4.");
      }
    } catch (err) {
      new import_obsidian.Notice(`Note Lock: \uC624\uB958 \u2014 ${errorMessage(err)}`);
    } finally {
      this.toggling = false;
      this.updateStatusBar();
    }
  }
  async saveAndShowReadingView(file) {
    for (const view of this.getMarkdownViews()) {
      if (view.file !== file) continue;
      await this.setViewMode(view, "preview");
      await view.save();
    }
  }
  async setViewMode(view, mode) {
    if (view.getMode() === mode) return;
    await view.setState({ ...view.getState(), mode }, { history: false });
  }
  updateStatusBar() {
    const filePath = this.getActiveFilePath();
    const locked = filePath !== null && isLocked(filePath);
    this.statusBarItem.toggle(filePath !== null);
    this.statusBarItem.setText(locked ? "\u{1F512} Locked" : "\u{1F513} Unlocked");
    this.statusBarItem.toggleClass("is-locked", locked);
    this.statusBarItem.toggleClass("is-unlocked", !locked);
  }
  // Keeps every pane showing a locked note out of editing mode
  enforceReadingView() {
    for (const view of this.getMarkdownViews()) {
      if (!view.file || view.getMode() === "preview" || this.switchingViews.has(view)) continue;
      const filePath = this.getFullPath(view.file.path);
      if (!filePath || !isLocked(filePath)) continue;
      this.switchingViews.add(view);
      new import_obsidian.Notice("\u{1F512} \uC774 \uB178\uD2B8\uB294 \uC7A0\uACA8 \uC788\uC2B5\uB2C8\uB2E4. \uBA3C\uC800 \uC7A0\uAE08\uC744 \uD574\uC81C\uD558\uC138\uC694.");
      this.setViewMode(view, "preview").catch((err) => new import_obsidian.Notice(`Note Lock: \uC624\uB958 \u2014 ${errorMessage(err)}`)).finally(() => this.switchingViews.delete(view));
    }
  }
  // Obsidian rewrites links one note at a time and stops at the first write
  // error, so a single locked note would also leave unlocked notes with broken
  // links. Unlock the affected notes just while Obsidian rewrites their links.
  patchLinkUpdates() {
    const cache = this.app.metadataCache;
    const original = cache.updateInternalLinks;
    if (typeof original !== "function") {
      console.warn("Note Lock: updateInternalLinks not found; links in locked notes will not be updated.");
      return;
    }
    const wasOwnProperty = Object.prototype.hasOwnProperty.call(cache, "updateInternalLinks");
    let active = true;
    let queue = Promise.resolve();
    const patched = (updates) => {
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
      if (cache.updateInternalLinks !== patched) return;
      if (wasOwnProperty) cache.updateInternalLinks = original;
      else delete cache.updateInternalLinks;
    });
  }
  unlockTemporarily(vaultPaths) {
    const originalModes = /* @__PURE__ */ new Map();
    for (const vaultPath of vaultPaths) {
      const filePath = this.getFullPath(vaultPath);
      if (!filePath || !isLocked(filePath)) continue;
      try {
        const mode = getMode(filePath);
        unlockFile(filePath);
        originalModes.set(filePath, mode);
      } catch (err) {
        new import_obsidian.Notice(`Note Lock: \uB9C1\uD06C \uAC31\uC2E0\uC744 \uC704\uD574 \uC7A0\uAE08\uC744 \uD480\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4 (${vaultPath}) \u2014 ${errorMessage(err)}`);
      }
    }
    return () => {
      for (const [filePath, mode] of originalModes) {
        try {
          (0, import_fs.chmodSync)(filePath, mode);
        } catch (err) {
          new import_obsidian.Notice(`Note Lock: \uB2E4\uC2DC \uC7A0\uADF8\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4 \u2014 ${errorMessage(err)}`, 0);
        }
      }
    };
  }
};
