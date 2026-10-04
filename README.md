# today-popup

> **상태: 시작프로그램 등록 끝, 실제 로그인 확인 대기** (2026-10-04)

바탕화면 위쪽 가운데에 붙어 있는 "오늘" 위젯. 바탕화면의 일부처럼 동작한다.
`C:\dev\WORKLOG.md` 의 가장 최근 **"다음에 할 것"**, 프로젝트 상태, 시각, 뉴스를 보여준다.

## 완료 조건

- [ ] 로그인하면 화면 위쪽 가운데에 위젯이 부드럽게 내려온다
- [x] 다른 창을 띄우면 가려지고, `Win+D` 를 누르면 다시 보인다 (spike 에서 확인)
- [x] 숨기기를 누르면 위로 사라지고, 위쪽 가운데로 마우스를 가져가면 버튼이 나와서 다시 열린다
- [ ] 할 일을 체크하고 재부팅해도 체크가 남아 있다. WORKLOG 에 새 기록이 생기면 새 목록으로 바뀐다
- [ ] 인사·시각·프로젝트 상태·뉴스가 보인다. 인터넷이 끊겨도 나머지는 정상이다
- [ ] 일주일 써보고 매일 실제로 보는지 판단한다

## 구조

| 경로 | 역할 |
|---|---|
| `src/` | 화면 (HTML/CSS/JS) |
| `src-tauri/src/desktop.rs` | 창을 바탕화면의 자식으로 붙이고 위치·크기를 정한다 |
| `src-tauri/src/data.rs` | 설정, WORKLOG 파싱, 프로젝트 상태, 체크 저장 |
| `mockup/` | 밝은 유리 테마 목업 (Branja 레퍼런스) |
| `src-tauri/src/news.rs` | Google News RSS, 링크 열기 |
| `install.bat` / `uninstall.bat` | 배포용 exe 빌드 + 시작프로그램 바로가기 / 제거 |

## 설정

처음 실행하면 `%APPDATA%\dev.mung2moon.today-popup\config.json` 이 생긴다 (형식은 `config.example.json`).
체크 상태는 같은 폴더의 `checks.json` 에 저장된다. WORKLOG 는 읽기만 한다.

## 빌드

필요한 것: Node, Rust (stable-msvc), VS 2022 Build Tools (C++ 데스크톱)

```bash
npm install
cd src-tauri && cargo build      # 디버그
npm run tauri build               # 배포용 exe
```

## 자원

배포용 exe 10 MB, 메모리 약 150 MB (WebView2 131 + 본체 16).
GPU 가속을 켜면 GPU 프로세스만 240 MB 를 써서 `--disable-gpu` 로 껐다.
`backdrop-filter` 는 투명 창 뒤 바탕화면을 흐리게 하지 못해서 뺐다.
**검증 안 됨:** GPU 를 끈 상태에서 숨김·열기 모션이 끊기지 않는지 (정지 화면으로만 확인)

## spike 결과 (2026-10-04, Windows 11 26200)

**바탕화면에만 보이면서 마우스를 받는 창** 을 어떻게 만들 것인가.

| 방식 | 결과 |
|---|---|
| A. 항상 맨 아래 창 + 바탕화면이 앞에 오면 잠깐 topmost (Rainmeter 방식) | 덮임 ✅, 전부 최소화 ✅, **`Win+D` ❌** — topmost 로 올려도 안 보인다. 숨김(cloak)·최소화 상태도 아니었다 |
| **B. `Progman` 의 자식 창 (아이콘 층 위)** | 덮임 ✅, `Win+D` ✅, 클릭 ✅ (포커스를 뺏지 않음), 투명 유리 ✅, 작업표시줄·Alt+Tab 안 나옴 ✅ |

→ **B 채택.** 주의할 점:
- Tauri 의 `show()` 가 창 스타일을 다시 쓰므로 `attach()` 는 `show()` **뒤에** 부른다
- **검증 안 됨:** 탐색기(explorer.exe) 재시작 시 `Progman` 이 새로 생기면 위젯이 같이 사라질 수 있다 → `TaskbarCreated` 메시지로 다시 붙이기 필요
- **검증 안 됨:** 다중 모니터, 배율이 다른 모니터
- 창 크기만큼은 바탕화면 클릭(아이콘·우클릭 메뉴)을 가로챈다 → 숨김 상태에서는 창을 작게 줄인다
