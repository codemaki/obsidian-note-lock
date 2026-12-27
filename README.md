# Note Lock

macOS의 파일 쓰기 권한(`chmod`)을 이용해 Obsidian 노트를 OS 레벨에서 잠금/해제하는 플러그인입니다.

> macOS 전용 플러그인입니다.

## 기능

- **토글 커맨드**: Command Palette에서 "Toggle note lock"으로 현재 노트 잠금/해제
- **상태바 표시**: 우측 하단에 현재 노트의 잠금 상태 실시간 표시, 클릭으로 토글
- **자동 뷰 전환**: 잠긴 노트를 열면 Reading View로 전환, 해제하면 Editing View로 복원
- **토스트 알림**: 잠금/해제 시 알림 표시
- **링크 자동 갱신 유지**: 링크된 문서나 제목(heading)의 이름이 바뀌면 잠긴 노트의 링크도 갱신한 뒤 다시 잠금

| 상태 | 상태바 |
|------|--------|
| 잠김 | 🔒 Locked |
| 안 잠김 | 🔓 Unlocked |

## 설치

1. 이 저장소를 빌드하거나 릴리즈에서 `main.js`, `manifest.json`, `styles.css`를 다운로드
2. vault의 `.obsidian/plugins/obsidian-note-lock/` 폴더에 세 파일을 복사
3. Obsidian → Settings → Community Plugins → **Note Lock** 활성화

```bash
mkdir -p <your-vault>/.obsidian/plugins/obsidian-note-lock
cp main.js manifest.json styles.css <your-vault>/.obsidian/plugins/obsidian-note-lock/
```

## 빌드

```bash
npm install
npm run build   # 프로덕션 빌드
npm run dev     # watch 모드
```

## 동작 원리

잠금 상태는 `fs.statSync`의 `mode` 필드에서 user write 비트(`0o200`)가 해제되어 있는지로 판별합니다.

- 잠금: 편집 내용을 저장한 뒤 `chmod a-w` (모든 사용자 쓰기 권한 제거)
- 해제: `chmod u+w` (소유자 쓰기 권한 복원)

파일 내용 편집은 차단되지만, 파일 이동/이름 변경은 디렉토리 권한에 따라 가능합니다.

### 이름 변경과 링크 갱신

Obsidian은 이름이 바뀐 문서를 링크한 노트들을 하나씩 수정하는데, 쓰기에 실패하면 거기서 중단합니다. 잠긴 노트가 하나만 있어도 나머지 노트의 링크까지 깨질 수 있으므로, 플러그인은 갱신 대상 중 잠긴 노트만 잠시 풀고 갱신이 끝나면 원래 권한으로 되돌립니다. frontmatter 링크도 포함됩니다.

이 기능은 Obsidian의 비공개 API(`metadataCache.updateInternalLinks`)를 사용하므로, 이후 버전에서 API가 바뀌면 동작하지 않을 수 있습니다.

## 한계

- 실수로 인한 수정을 막는 용도이며 보안 기능이 아닙니다. 같은 사용자 권한의 프로그램은 잠금을 풀 수 있습니다.
- 동기화 도구나 git처럼 파일을 통째로 교체하는 프로그램은 잠긴 노트도 바꿀 수 있으며, 이때 잠금이 풀릴 수 있습니다.
- 속성(property) 이름 일괄 변경은 잠긴 노트에 적용되지 않고, 잠긴 노트를 만나면 중단됩니다.

## 요구사항

- macOS
- Obsidian 1.0.0 이상
