//! Google News RSS 에서 칸마다 맨 위 기사 하나를 가져온다.
use serde::Serialize;

use crate::data::NewsQuery;
use crate::extra::get;

#[derive(Serialize)]
pub struct News {
    pub label: String,
    pub title: String,
    pub source: String,
    pub link: String,
}

/// 칸들을 동시에 받는다 (차례로 받으면 칸 수만큼 기다린다). 순서는 설정 순서 그대로
pub fn fetch(queries: &[NewsQuery]) -> Vec<News> {
    std::thread::scope(|sc| {
        let handles: Vec<_> = queries.iter().map(|q| sc.spawn(move || fetch_one(q))).collect();
        handles.into_iter().filter_map(|h| h.join().ok().flatten()).collect()
    })
}

fn fetch_one(q: &NewsQuery) -> Option<News> {
    // 외국 뉴스만: 미국판 영어 피드
    const LOCALE: &str = "hl=en-US&gl=US&ceid=US:en";
    let url = if q.query.trim() == "@world" {
        // 세계 섹션 맨 위 = 구글이 고른 가장 큰 뉴스
        format!("https://news.google.com/rss/headlines/section/topic/WORLD?{LOCALE}")
    } else {
        format!("https://news.google.com/rss/search?q={}&{LOCALE}", encode(&q.query))
    };
    let body = get(&url)?;
    let item = between(&body, "<item>", "</item>")?;
    let raw = unescape(between(item, "<title>", "</title>")?);
    let link = unescape(between(item, "<link>", "</link>")?);
    // 제목 끝의 " - 언론사" 를 떼어 출처로 쓴다
    let (title, source) = match raw.rsplit_once(" - ") {
        Some((t, s)) => (t.to_string(), s.to_string()),
        None => (raw.clone(), String::new()),
    };
    Some(News { label: q.label.clone(), title, source, link })
}

fn between<'a>(s: &'a str, open: &str, close: &str) -> Option<&'a str> {
    let start = s.find(open)? + open.len();
    let end = s[start..].find(close)? + start;
    Some(&s[start..end])
}

fn unescape(s: &str) -> String {
    s.replace("<![CDATA[", "").replace("]]>", "")
        .replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"")
        .replace("&#39;", "'").replace("&apos;", "'").replace("&amp;", "&")
}

pub(crate) fn encode(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(),
            b' ' => "+".to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

/// 기본 브라우저로 연다. http(s) 주소만 받는다.
pub fn open(link: &str) {
    if link.starts_with("https://") || link.starts_with("http://") {
        let _ = std::process::Command::new("rundll32").args(["url.dll,FileProtocolHandler", link]).spawn();
    }
}
