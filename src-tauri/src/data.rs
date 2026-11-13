//! 위젯에 보여줄 데이터: 설정, WORKLOG 의 "다음에 할 것", 프로젝트 상태, 체크 상태.
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

// --- 설정 ------------------------------------------------------------------

#[derive(Serialize, Deserialize, Clone)]
#[serde(default)]
pub struct Config {
    pub name: String,
    pub worklog: PathBuf,
    pub projects_dir: PathBuf,
    pub news: Vec<NewsQuery>,
    pub weather: crate::extra::Place,
    /// 핀 보드에 쓰는 디자인 피드 (이름은 예전 설정 파일과 맞추려고 그대로 둔다)
    pub picks: Vec<crate::extra::Feed>,
    /// 테마를 하나로 고정할 때 이름 (livery · court). 비우면 잠금 해제마다 순환
    pub theme: Option<String>,
    /// 바탕화면 아이콘 뒤에 테마 배경을 깐다. false 면 Windows 배경 그대로
    pub wall: bool,
    /// 켤 때·잠금 풀 때 화면 가운데 인사를 보여 준다. false 면 위젯만 바로 내려온다
    pub greet: bool,
    /// Gallery 방에서 고른 것 (벽·조명·배치·늘 걸어 둘 그림 주소 등). 모양과 기본값은 src/gallery-room.js 의 표와 pick 이 정하고
    /// 여기서는 그대로 보관한다 (2026-11-14 까지는 문자열 일곱 칸짜리 구조체였다. 고르기가 늘 때마다 Rust 를 고치지 않으려고 바꿨다)
    pub gallery: serde_json::Map<String, serde_json::Value>,
    /// 테마마다 고유한 기능의 설정 (설정 창의 '○○ 꾸미기'). 테마 이름 → 값 묶음 (예: frost → photo·hand·motion).
    /// 모양은 앱 쪽 JS 가 정하고 여기서는 그대로 보관한다. 없거나 모르는 값이면 각 테마가 기본값을 쓴다
    pub looks: serde_json::Map<String, serde_json::Value>,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct NewsQuery {
    pub label: String,
    /// Google News 검색어. "@world" 는 세계 섹션 맨 위 기사
    pub query: String,
}

const CARS_QUERY: &str = "(\"concept car\" OR \"world premiere\" OR unveiled) (site:motor1.com OR site:carscoops.com OR site:topgear.com OR site:caranddriver.com OR site:autocar.co.uk) when:7d";
const MAKING_QUERY: &str = "\"Bambu Lab\" OR \"Prusa\" OR \"3D printer\" launch when:7d";

impl Default for Config {
    fn default() -> Self {
        // 이 저장소의 부모 폴더(C:\dev)를 기본값으로 쓴다
        let dev = Path::new(env!("CARGO_MANIFEST_DIR")).parent().and_then(Path::parent).unwrap_or(Path::new("."));
        Config {
            name: "Jimin".into(),
            worklog: dev.join("WORKLOG.md"),
            projects_dir: dev.to_path_buf(),
            news: vec![
                NewsQuery { label: "World".into(), query: "@world".into() },
                NewsQuery { label: "Cars".into(), query: CARS_QUERY.into() },
                NewsQuery { label: "Making".into(), query: MAKING_QUERY.into() },
            ],
            weather: crate::extra::Place { name: "천안".into(), lat: 36.815, lon: 127.114 },
            picks: vec![
                crate::extra::Feed { source: "Dezeen".into(), url: "https://www.dezeen.com/design/furniture/feed/".into() },
                crate::extra::Feed { source: "Yanko Design".into(), url: "https://www.yankodesign.com/feed/".into() },
                crate::extra::Feed { source: "designboom".into(), url: "https://www.designboom.com/design/feed/".into() },
            ],
            theme: None,
            wall: true,
            greet: true,
            gallery: serde_json::Map::new(),
            looks: serde_json::Map::new(),
        }
    }
}

/// 설정 폴더의 config.json 을 읽는다. 없으면 기본값으로 만들어 둔다.
pub fn load_config(dir: &Path) -> Config {
    let path = dir.join("config.json");
    if let Ok(text) = fs::read_to_string(&path) {
        // 메모장·PowerShell 이 붙이는 BOM 은 떼고 읽는다
        if let Ok(cfg) = serde_json::from_str(text.trim_start_matches('\u{feff}')) {
            return cfg;
        }
        // 읽지 못해도 사용자가 고친 설정을 기본값으로 덮어쓰지 않는다. 깨진 파일은 옆에 남겨 둔다
        let _ = fs::copy(&path, dir.join("config.broken.json"));
        return Config::default();
    }
    let cfg = Config::default();
    let _ = save_config(dir, &cfg);
    cfg
}

/// 설정을 config.json 에 쓴다. 쓰다 꺼져도 파일이 반쯤 남지 않게 옆에 쓰고 바꿔 끼운다
pub fn save_config(dir: &Path, cfg: &Config) -> std::io::Result<()> {
    fs::create_dir_all(dir)?;
    let tmp = dir.join("config.json.tmp");
    fs::write(&tmp, serde_json::to_string_pretty(cfg).unwrap_or_default())?;
    fs::rename(&tmp, dir.join("config.json"))
}

// --- 화면에 넘기는 것 -------------------------------------------------------

#[derive(Serialize)]
pub struct Todo {
    pub id: String,
    /// 이 할 일이 적힌 기록의 날짜 줄
    pub date: String,
    /// 어느 프로젝트의 할 일인지. 알 수 없으면 None
    pub project: Option<String>,
    pub text: String,
    pub done: bool,
}

#[derive(Serialize)]
pub struct Project {
    pub name: String,
    pub label: String,
    /// plan | active | wait | done
    pub kind: &'static str,
}

#[derive(Serialize)]
pub struct Today {
    pub name: String,
    pub theme: Option<String>,
    pub todos: Vec<Todo>,
    pub projects: Vec<Project>,
}

pub fn today(cfg: &Config, checks: &Checks) -> Today {
    let projects = projects(&cfg.projects_dir);
    let names: Vec<String> = projects.iter().map(|p| p.name.clone()).collect();
    let text = fs::read_to_string(&cfg.worklog).unwrap_or_default();
    let entries = parse_entries(&text, &names);
    let todos = collect_todos(&entries, LOOKBACK_DAYS)
        .into_iter()
        .map(|(date, project, text)| {
            let id = todo_id(&date, &text);
            Todo { done: checks.contains_key(&id), id, date, project, text }
        })
        .collect();
    Today { name: cfg.name.clone(), theme: cfg.theme.clone(), todos, projects }
}

// --- WORKLOG ---------------------------------------------------------------

/// 맨 위 기록 날짜에서 이만큼 전까지의 기록만 본다. 그보다 오래된 할 일은 묵은 것으로 본다
const LOOKBACK_DAYS: i64 = 21;

pub struct Entry {
    /// "2026-09-25 (금)"
    pub date: String,
    /// (프로젝트, 할 일). 프로젝트를 알 수 없으면 None
    pub todos: Vec<(Option<String>, String)>,
}

/// WORKLOG 의 날짜별 기록을 위에서부터(최신부터) 읽는다.
///
/// 할 일의 프로젝트는 이렇게 정한다:
/// 1. 항목 앞의 `[프로젝트]` 표시
/// 2. `### 프로젝트 — 다음에 할 것` 절이면 그 프로젝트
/// 3. 그날 기록에 프로젝트 절이 하나뿐이면 그 프로젝트
pub fn parse_entries(text: &str, projects: &[String]) -> Vec<Entry> {
    struct Raw {
        date: String,
        sections: Vec<String>,
        todos: Vec<(Option<String>, String)>,
    }
    let is_project = |name: &str| projects.iter().any(|p| p == name);
    let mut raws: Vec<Raw> = vec![];
    // 지금 "다음에 할 것" 절 안이면 Some(그 절이 정한 프로젝트)
    let mut in_todo: Option<Option<String>> = None;
    for line in text.lines() {
        if let Some(rest) = line.strip_prefix("## ") {
            in_todo = None;
            if rest.as_bytes().get(4) == Some(&b'-') {
                raws.push(Raw { date: rest.trim().to_string(), sections: vec![], todos: vec![] });
            }
            continue;
        }
        let Some(raw) = raws.last_mut() else { continue };
        if let Some(h) = line.strip_prefix("### ") {
            let h = h.trim();
            let head = h.split([' ', '—']).next().unwrap_or("");
            if is_project(head) && !raw.sections.iter().any(|s| s == head) {
                raw.sections.push(head.to_string());
            }
            in_todo = h.ends_with("다음에 할 것").then(|| is_project(head).then(|| head.to_string()));
            continue;
        }
        let Some(section_project) = &in_todo else { continue };
        // 맨 앞 항목만. 들여쓴 줄은 세부 내용이라 위젯에는 안 띄운다
        // 끝낸 표시(~~취소선~~)가 된 할 일은 뺀다
        if let Some(item) = list_item(line).filter(|i| !i.starts_with("~~")) {
            let (tagged, text) = match item.strip_prefix('[').and_then(|r| r.split_once(']')) {
                Some((p, rest)) if is_project(p) => (Some(p.to_string()), rest.trim()),
                _ => (None, item),
            };
            raw.todos.push((tagged.or_else(|| section_project.clone()), text.to_string()));
        }
    }
    raws.into_iter()
        .map(|r| {
            let only = (r.sections.len() == 1).then(|| r.sections[0].clone());
            let todos = r.todos.into_iter().map(|(p, t)| (p.or_else(|| only.clone()), t)).collect();
            Entry { date: r.date, todos }
        })
        .collect()
}

/// 프로젝트마다 가장 최근 기록의 할 일만 모은다. 프로젝트를 모르는 할 일은 맨 위 기록 것만.
/// 반환: (기록 날짜, 프로젝트, 할 일)
pub fn collect_todos(entries: &[Entry], lookback: i64) -> Vec<(String, Option<String>, String)> {
    let Some(newest) = entries.first().and_then(|e| day_number(&e.date)) else { return vec![] };
    let mut seen: Vec<Option<String>> = vec![];
    let mut out = vec![];
    for (i, e) in entries.iter().enumerate() {
        if day_number(&e.date).is_none_or(|d| newest - d > lookback) {
            break;
        }
        let mut here: Vec<Option<String>> = vec![];
        for (p, t) in &e.todos {
            if seen.contains(p) || (p.is_none() && i > 0) {
                continue;
            }
            if !here.contains(p) {
                here.push(p.clone());
            }
            out.push((e.date.clone(), p.clone(), t.clone()));
        }
        seen.extend(here);
    }
    out
}

/// "2026-09-25 …" → 날짜끼리 빼서 일 수를 구할 수 있는 수 (그레고리력)
fn day_number(date: &str) -> Option<i64> {
    let y: i64 = date.get(0..4)?.parse().ok()?;
    let m: i64 = date.get(5..7)?.parse().ok()?;
    let d: i64 = date.get(8..10)?.parse().ok()?;
    let (y, m) = if m <= 2 { (y - 1, m + 9) } else { (y, m - 3) };
    Some(365 * y + y / 4 - y / 100 + y / 400 + (153 * m + 2) / 5 + d)
}

/// 맨 앞에서 시작하는 `- ` 또는 `1. ` 항목이면 그 내용
fn list_item(line: &str) -> Option<&str> {
    if let Some(rest) = line.strip_prefix("- ") {
        return Some(rest.trim());
    }
    let digits = line.chars().take_while(|c| c.is_ascii_digit()).count();
    if digits > 0 {
        return line[digits..].strip_prefix(". ").map(str::trim);
    }
    None
}

/// 기록 날짜 + 항목 내용으로 만든 id. 새 기록이 생기면 체크가 자연히 초기화된다.
fn todo_id(date: &str, text: &str) -> String {
    format!("{:016x}", fnv(&format!("{date} {text}")))
}

/// FNV-1a: 빌드가 바뀌어도 값이 같아야 하므로 표준 해셔를 쓰지 않는다 (체크 id·사진 캐시 이름)
pub fn fnv(s: &str) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in s.bytes() {
        h ^= b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

// --- 프로젝트 상태 ----------------------------------------------------------

/// 각 프로젝트 README.md 3번째 줄의 "상태: …" 를 읽는다.
pub fn projects(dir: &Path) -> Vec<Project> {
    let mut list: Vec<Project> = fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let readme = fs::read_to_string(e.path().join("README.md")).ok()?;
            let (kind, label) = kind_of(&status_of(readme.lines().nth(2)?)?);
            Some(Project { name: e.file_name().to_string_lossy().into(), kind, label: label.into() })
        })
        .collect();
    let rank = |k: &str| ["wait", "active", "plan", "paused", "done"].iter().position(|x| *x == k).unwrap_or(9);
    list.sort_by(|a, b| rank(a.kind).cmp(&rank(b.kind)).then(a.name.cmp(&b.name)));
    list
}

/// "상태:" 뒤의 글 전체
fn status_of(line: &str) -> Option<String> {
    let s = line.trim_start_matches('>').replace("**", "");
    let rest = s[s.find("상태:")? + "상태:".len()..].trim();
    (!rest.is_empty()).then(|| rest.to_string())
}

/// 상태 글을 나눈다: (kind, 보여줄 말). C:\dev\_상태\status_view.py 의 group_of 와 같은 규칙
fn kind_of(status: &str) -> (&'static str, &'static str) {
    let has = |words: &[&str]| words.iter().any(|w| status.contains(w));
    if has(&["중단"]) {
        ("paused", "중단")
    } else if has(&["보관", "사용 안 함"]) {
        ("done", "보관")
    // "주문 완료" 처럼 완료가 섞여 있어도 아직 물건을 기다리는 중이면 배송 대기
    } else if has(&["주문", "결제", "배송", "도착 예상"]) {
        ("wait", "배송 대기")
    } else if has(&["기획", "계획"]) {
        ("plan", "계획 중")
    // "동작 확인 완료. 다음은 …" 처럼 중간에 완료가 나오는 건 아직 진행 중이다
    } else if status.starts_with("완료") {
        ("done", "완료됨")
    } else {
        ("active", "진행 중")
    }
}

// --- 체크 상태 --------------------------------------------------------------

/// 체크한 할 일. /lightsout 이 이 파일을 읽어 WORKLOG 에 반영하므로 글을 그대로 남긴다
#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Checked {
    pub date: String,
    pub project: Option<String>,
    pub text: String,
}

pub type Checks = BTreeMap<String, Checked>;

pub fn load_checks(path: &Path) -> Checks {
    let text = fs::read_to_string(path).unwrap_or_default();
    if let Ok(map) = serde_json::from_str(&text) {
        return map;
    }
    // 예전 형식(id 목록)
    let ids: Vec<String> = serde_json::from_str(&text).unwrap_or_default();
    ids.into_iter().map(|id| (id, Checked::default())).collect()
}

pub fn save_checks(path: &Path, checks: &Checks) {
    let _ = fs::write(path, serde_json::to_string_pretty(checks).unwrap_or_default());
}

#[cfg(test)]
mod tests {
    use super::*;

    fn todos(text: &str, projects: &[&str]) -> Vec<(Option<String>, String)> {
        let projects: Vec<String> = projects.iter().map(|s| s.to_string()).collect();
        collect_todos(&parse_entries(text, &projects), 21).into_iter().map(|(_, p, t)| (p, t)).collect()
    }
    fn p(s: &str) -> Option<String> {
        Some(s.to_string())
    }

    /// gallery 가 문자열 일곱 칸짜리 구조체였던 때의 설정 파일도, 그림 주소 목록·숫자가 든 새 설정도 그대로 읽고 그대로 쓴다
    #[test]
    fn gallery_config_keeps_any_shape() {
        let old = r#"{ "name": "A", "gallery": { "wall": "panel", "floor": "marble", "light": "dusk", "paint": "green", "brush": "oil", "salon": "nine", "frame": "same" } }"#;
        let c: Config = serde_json::from_str(old).unwrap();
        assert_eq!(c.gallery["light"], "dusk");
        assert_eq!(c.gallery["salon"], "nine");
        let new = r##"{ "gallery": { "light": "leaf", "pins": ["https://example.com/a.jpg", "C:\\pic\\b.png"], "frames": ["3808"], "shuffle": 3, "hex": "#33414f" } }"##;
        let c: Config = serde_json::from_str(new).unwrap();
        let back: Config = serde_json::from_str(&serde_json::to_string(&c).unwrap()).unwrap();
        assert_eq!(back.gallery["pins"][1], "C:\\pic\\b.png");
        assert_eq!(back.gallery["shuffle"], 3);
        let none: Config = serde_json::from_str("{}").unwrap();
        assert!(none.gallery.is_empty(), "gallery 가 없으면 빈 묶음 (기본값은 gallery-room.js 가 채운다)");
    }

    #[test]
    fn latest_todos_per_project() {
        let text = "# 작업 로그\n\n---\n\n\
## 2026-09-25 (금)\n\n### fado-cage\n- 무시\n\n### 다음에 할 것\n- A 하기\n  - 세부 내용\n- B 하기\n\n---\n\n\
## 2026-09-19 (토)\n\n### desk-clock\n- x\n\n### 다음에 할 것\n- C 하기\n\n---\n\n\
## 2026-09-18 (금)\n\n### desk-clock\n### fado-cage\n\n### 다음에 할 것\n- [fado-cage] 옛날 것\n- [desk-clock] 더 옛날 것\n- 모르는 것\n\n---\n\n\
## 2026-08-01 (토)\n\n### sand-toy\n\n### 다음에 할 것\n- 너무 옛날 것\n";
        assert_eq!(
            todos(text, &["fado-cage", "desk-clock", "sand-toy"]),
            vec![(p("fado-cage"), "A 하기".into()), (p("fado-cage"), "B 하기".into()), (p("desk-clock"), "C 하기".into())]
        );
    }

    #[test]
    fn tagged_items_and_project_sections() {
        let text = "## 2026-10-04 (일)\n\n### a\n### b\n\n### 다음에 할 것\n- [a] 하나\n- ~~[a] 끝낸 것~~\n- [b] 둘\n- 셋\n\n### b — 다음에 할 것\n- 넷\n";
        assert_eq!(
            todos(text, &["a", "b"]),
            vec![(p("a"), "하나".into()), (p("b"), "둘".into()), (None, "셋".into()), (p("b"), "넷".into())]
        );
    }

    #[test]
    fn status_line_variants() {
        let k = |line: &str| kind_of(&status_of(line).unwrap()).1;
        assert_eq!(k("> **상태: 진행 중** — [`desk-monitor`]"), "진행 중");
        assert_eq!(k("상태: 판 결제 완료(Beeplastic, 10/17~22 도착 예상)"), "배송 대기");
        assert_eq!(k("> **상태: 설계 끝, 스테인리스 받침 주문 완료 (2026-09-26)**"), "배송 대기");
        assert_eq!(k("> **상태: 사용 안 함 (보관용)**"), "보관");
        assert_eq!(k("> **상태: 완료**"), "완료됨");
        assert_eq!(k("> **상태: 완료 (2026-10-09) — 트레이 두 개 사포질·받침 조립 끝**"), "완료됨");
        assert_eq!(k("> **상태: 중단** · GitHub 에 올리지 않는다"), "중단");
        assert_eq!(k("> **상태: 진행 중** — ESP32 Mini 기본 동작 확인 완료. 다음은 GY-91"), "진행 중");
        assert_eq!(k("> **상태: AI 채점 실물 동작 확인 (2026-10-09), 다듬는 중**"), "진행 중");
        assert_eq!(k("상태: 메인 창 하단 광고 동작 확인, 팝업 광고 규칙 추가·실물 확인 대기"), "진행 중");
        assert_eq!(k("> **상태: 기획** — 부품 구매 전"), "계획 중");
        assert_eq!(k("> **상태: 초안 완성 — 사진 대기 중**"), "진행 중");
    }
}

#[cfg(test)]
mod real {
    // 실제 WORKLOG 로 확인: cargo test real -- --ignored --nocapture
    #[test]
    #[ignore]
    fn print_real_todos() {
        let cfg = super::Config::default();
        for t in super::today(&cfg, &Default::default()).todos {
            println!("{} {} [{}] {}", t.id, t.date, t.project.unwrap_or_default(), t.text);
        }
    }

    #[test]
    #[ignore]
    fn print_real_projects() {
        for p in super::projects(&super::Config::default().projects_dir) {
            println!("{:8} {:10} {}", p.kind, p.label, p.name);
        }
    }
}
