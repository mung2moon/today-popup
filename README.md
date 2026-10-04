# today-popup

> **상태: 날씨·픽·펼치기·첫 인사 추가, 실제 로그인 확인 대기** (2026-10-04)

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
| `src-tauri/src/extra.rs` | 날씨 (Open-Meteo, 키 없음), 가구·제품 픽 (Dezeen·Yanko Design·designboom RSS 의 이미지·요약) |
| `src/dev-mock.js` | 일반 브라우저로 열면 예시 데이터로 화면을 띄운다 (`.claude/launch.json` 의 `today-popup`) |
| `src-tauri/src/news.rs` | Google News RSS (미국판 영어: World 섹션 맨 위, 디자인 매체, 3D 프린터 출시), 링크 열기 |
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

## 화면

- **켤 때:** 화면 가운데 인사 ("Good Evening, Jimin" 등, 켤 때마다 다음 말로 순환) 약 2초 → 위쪽 패널
- **기본 패널:** 인사·시각·날짜·날씨, 다음에 할 것, 프로젝트
- **아래로 스크롤 (또는 손잡이 클릭):** 가구·제품 픽 3개 + 뉴스 3개 (World · Cars · Making) 가 펼쳐진다. 위로 스크롤하면 접힌다
- 레이아웃 기준: 8px 격자 (Material 3), 겹친 모서리 반지름 = 바깥 - 여백 (Apple HIG), 보조 글자 대비 4.5:1·누르는 곳 24px 이상 (WCAG 2.2)

## 자원과 모션

배포용 exe 10 MB, 메모리 약 290 MB (이미지 포함).
숨김·열기 모션을 프레임 간격으로 재서 정했다 (2026-10-04, 120Hz 모니터):

| 설정 | 평균 프레임 | 33 ms 넘는 프레임 | 메모리 |
|---|---|---|---|
| GPU 끔 + `filter: blur` 모션 | 약 40 fps | 모션마다 7~11개 | 약 150 MB |
| GPU 끔, blur 뺌 | 50~65 fps | 0~4개 | 약 150 MB |
| GPU 켬, blur 뺌 | 약 105 fps | 0개 | 약 340 MB |
| **GPU 켬 + 래스터는 CPU (`--disable-gpu-rasterization`) (채택)** | **약 105 fps** | **0개** | **약 250 MB** |

프레임 수를 60 으로 묶는 WebView2 설정은 믿을 만한 것이 없고, 묶어도 메모리는 거의 줄지 않는다 (메모리는 GPU 프로세스가 잡아 두는 양이 대부분).
`backdrop-filter` 는 투명 창 뒤 바탕화면을 흐리게 하지 못해서 뺐다.

## 할 일 목록 규칙

위젯은 "다음에 할 것" 의 **맨 앞 줄만** 보여준다. 들여쓴 하위 줄(세부 내용)은 숨긴다.
그래서 WORKLOG 는 `- 짧은 한 줄 ~하기` + 들여쓴 세부 내용으로 쓴다 (`/lightsout` 명령에 반영).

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
