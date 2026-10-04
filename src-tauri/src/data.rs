//! 위젯에 보여줄 데이터: 설정, WORKLOG 의 "다음에 할 것", 프로젝트 상태, 체크 상태.
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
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
    pub picks: Vec<crate::extra::Feed>,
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
        }
    }
}

/// 설정 폴더의 config.json 을 읽는다. 없으면 기본값으로 만들어 둔다.
pub fn load_config(dir: &Path) -> Config {
    let path = dir.join("config.json");
    if let Ok(text) = fs::read_to_string(&path) {
        if let Ok(cfg) = serde_json::from_str(&text) {
            return cfg;
        }
    }
    let cfg = Config::default();
    let _ = fs::create_dir_all(dir);
    let _ = fs::write(&path, serde_json::to_string_pretty(&cfg).unwrap_or_default());
    cfg
}

// --- 화면에 넘기는 것 -------------------------------------------------------

#[derive(Serialize)]
pub struct Todo {
    pub id: String,
    pub text: String,
    pub done: bool,
}

#[derive(Serialize)]
pub struct Project {
    pub name: String,
    pub label: String,
    /// active | plan | done | idle
    pub kind: &'static str,
}

#[derive(Serialize)]
pub struct Today {
    pub name: String,
    /// WORKLOG 맨 위 기록의 날짜 줄, 예: "2026-09-25 (금)"
    pub date: Option<String>,
    pub todos: Vec<Todo>,
    pub projects: Vec<Project>,
}

pub fn today(cfg: &Config, checks: &BTreeSet<String>) -> Today {
    let (date, items) = fs::read_to_string(&cfg.worklog).map(|t| parse_worklog(&t)).unwrap_or((None, vec![]));
    let todos = items
        .into_iter()
        .map(|text| {
            let id = todo_id(date.as_deref().unwrap_or(""), &text);
            Todo { done: checks.contains(&id), id, text }
        })
        .collect();
    Today { name: cfg.name.clone(), date, todos, projects: projects(&cfg.projects_dir) }
}

// --- WORKLOG ---------------------------------------------------------------

/// 첫 `## 날짜` 기록 안의 `### 다음에 할 것` 항목들을 꺼낸다 (최신 기록이 맨 위).
pub fn parse_worklog(text: &str) -> (Option<String>, Vec<String>) {
    let mut date = None;
    let mut in_todo = false;
    let mut items: Vec<String> = vec![];
    for line in text.lines() {
        if let Some(rest) = line.strip_prefix("## ") {
            if date.is_some() {
                break; // 두 번째 기록에 닿으면 끝
            }
            if rest.as_bytes().get(4) == Some(&b'-') {
                date = Some(rest.trim().to_string());
            }
            continue;
        }
        if date.is_none() {
            continue;
        }
        if line.starts_with("---") {
            break;
        }
        if let Some(h) = line.strip_prefix("### ") {
            in_todo = h.trim() == "다음에 할 것";
            continue;
        }
        let t = line.trim();
        if !in_todo || t.is_empty() {
            continue;
        }
        // 맨 앞 항목만 보여준다. 들여쓴 줄은 세부 내용이라 위젯에는 안 띄운다
        if let Some(item) = list_item(line) {
            items.push(item.to_string());
        }
    }
    (date, items)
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
    // FNV-1a: 빌드가 바뀌어도 값이 같아야 하므로 표준 해셔를 쓰지 않는다
    let mut h: u64 = 0xcbf29ce484222325;
    for b in date.bytes().chain([0]).chain(text.bytes()) {
        h ^= b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    format!("{h:016x}")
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
            let label = status_of(readme.lines().nth(2)?)?;
            Some(Project { name: e.file_name().to_string_lossy().into(), kind: kind_of(&label), label: shorten(&label, 12) })
        })
        .collect();
    let rank = |k: &str| ["active", "plan", "done", "idle"].iter().position(|x| *x == k).unwrap_or(9);
    list.sort_by(|a, b| rank(a.kind).cmp(&rank(b.kind)).then(a.name.cmp(&b.name)));
    list
}

fn status_of(line: &str) -> Option<String> {
    let s = line.trim_start_matches('>').replace("**", "");
    let rest = s[s.find("상태:")? + "상태:".len()..].trim();
    let end = ["—", " - ", "(", ",", "·"].iter().filter_map(|p| rest.find(p)).min().unwrap_or(rest.len());
    let label = rest[..end].trim();
    (!label.is_empty()).then(|| label.to_string())
}

fn kind_of(label: &str) -> &'static str {
    if label.contains("사용 안 함") || label.contains("보관") {
        "idle"
    } else if label.starts_with("완료") || label.starts_with("동작 확인") {
        "done"
    } else if label.starts_with("기획") || label.contains("초안") {
        "plan"
    } else {
        "active"
    }
}

fn shorten(s: &str, n: usize) -> String {
    if s.chars().count() <= n {
        s.to_string()
    } else {
        s.chars().take(n - 1).collect::<String>() + "…"
    }
}

// --- 체크 상태 --------------------------------------------------------------

pub fn load_checks(path: &Path) -> BTreeSet<String> {
    fs::read_to_string(path).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

pub fn save_checks(path: &Path, checks: &BTreeSet<String>) {
    let _ = fs::write(path, serde_json::to_string(checks).unwrap_or_default());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_only_the_latest_entry() {
        let text = "# 작업 로그\n\n---\n\n## 2026-09-25 (금)\n\n### fado-cage\n- 무시\n\n### 다음에 할 것\n- **A** 확인\n  이어지는 줄\n- B\n\n---\n\n## 2026-09-19 (토)\n\n### 다음에 할 것\n- 옛날 것\n";
        let (date, items) = parse_worklog(text);
        assert_eq!(date.as_deref(), Some("2026-09-25 (금)"));
        assert_eq!(items, vec!["**A** 확인", "B"]);
    }

    #[test]
    fn status_line_variants() {
        assert_eq!(status_of("> **상태: 진행 중** — [`desk-monitor`]").as_deref(), Some("진행 중"));
        assert_eq!(status_of("상태: 판 결제 완료(Beeplastic, 10/17)").as_deref(), Some("판 결제 완료"));
        assert_eq!(kind_of("사용 안 함"), "idle");
        assert_eq!(kind_of("판 결제 완료"), "active");
    }
}
