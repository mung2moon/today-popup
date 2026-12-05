//! 창을 바탕화면(Progman)의 자식 창으로 붙인다.
//!
//! 바탕화면의 일부가 되므로 다른 창이 덮으면 가려지고, 최소화하거나 Win+D 로
//! 바탕화면을 보면 같이 보인다. 아이콘 층(SHELLDLL_DefView)보다 위에 두어 마우스를 받는다.
//! 자식 창이라 작업표시줄·Alt+Tab 에도 나오지 않는다.
//!
//! "항상 맨 아래 창 + Win+D 때 topmost" 방식은 Win11(26200)에서 Win+D 뒤에 보이지 않아 버렸다.
use std::sync::atomic::{AtomicIsize, Ordering};
use std::sync::{Mutex, OnceLock};

use windows::core::w;
use windows::Win32::System::Threading::GetCurrentThreadId;
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
use windows::Win32::System::RemoteDesktop::{WTSRegisterSessionNotification, NOTIFY_FOR_THIS_SESSION};
use windows::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
use windows::Win32::Graphics::Gdi::{RedrawWindow, ScreenToClient, RDW_ALLCHILDREN, RDW_ERASE, RDW_INVALIDATE, RDW_UPDATENOW};
use windows::Win32::UI::WindowsAndMessaging::*;

/// 떠 있는 창(팝업)을 `parent` 의 자식 창으로 바꿔 붙인다
unsafe fn adopt(hwnd: HWND, parent: HWND) {
    let style = GetWindowLongPtrW(hwnd, GWL_STYLE);
    SetWindowLongPtrW(hwnd, GWL_STYLE, (style & !(WS_POPUP.0 as isize)) | WS_CHILD.0 as isize);
    let _ = SetParent(hwnd, Some(parent));
}

pub fn attach(hwnd: HWND) {
    unsafe {
        let Ok(progman) = FindWindowW(w!("Progman"), None) else { return };
        adopt(hwnd, progman);
        let _ = SetWindowPos(hwnd, Some(HWND_TOP), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW);
    }
}

/// 화면 좌표(물리 픽셀)로 창 위치·크기를 정한다. 자식 창이라 부모 기준 좌표로 바꿔 넣는다.
pub fn place(hwnd: HWND, x: i32, y: i32, w: i32, h: i32) {
    unsafe {
        let parent = GetParent(hwnd).ok();
        // 줄어들기 전 자리 (부모 기준 좌표)
        let mut old = RECT::default();
        let _ = GetWindowRect(hwnd, &mut old);
        let mut pt = POINT { x, y };
        if let Some(p) = parent {
            let _ = ScreenToClient(p, &mut pt);
            let mut a = POINT { x: old.left, y: old.top };
            let mut b = POINT { x: old.right, y: old.bottom };
            let _ = ScreenToClient(p, &mut a);
            let _ = ScreenToClient(p, &mut b);
            old = RECT { left: a.x, top: a.y, right: b.x, bottom: b.y };
        }
        let _ = SetWindowPos(hwnd, Some(HWND_TOP), pt.x, pt.y, w, h, SWP_NOACTIVATE);
        // 창이 줄어 드러난 자리를 바탕화면(배경·아이콘 층)이 다시 그리게 한다.
        // 안 하면 예전 위젯 그림이 잔상으로 남는다
        if let Some(p) = parent {
            let _ = RedrawWindow(Some(p), Some(&old), None, RDW_INVALIDATE | RDW_ERASE | RDW_ALLCHILDREN | RDW_UPDATENOW);
        }
    }
}

// --- 아이콘 뒤 배경 창 -------------------------------------------------------

/// 배경 창을 바탕화면 아이콘 **뒤**에 붙이고 (x, y, w, h) 화면 좌표(물리 픽셀)를 덮게 한다.
///
/// 24H2 이후 Progman 안의 순서는 위젯 → SHELLDLL_DefView(아이콘) → WorkerW(배경 그림).
/// WebView2 는 DirectComposition 으로 그려서 WorkerW 의 자식이면 그대로 보이고, 아이콘이 그 위에 그려진다.
/// 레이어드 창으로 만들지 않는다: 레이어드는 움직일 때마다 화면 전체를 GPU 에서 읽어와 다시 넘겨 끊긴다
/// (GDI 로 그리는 창만 레이어드가 있어야 보였다, README spike).
pub fn attach_wall(hwnd: HWND, x: i32, y: i32, w: i32, h: i32) {
    unsafe {
        let Ok(progman) = FindWindowW(w!("Progman"), None) else { return };
        // 배경 그림용 WorkerW 를 만들어 달라는 비공식 메시지 (Wallpaper Engine·Lively 와 같은 방법)
        let _ = SendMessageTimeoutW(progman, 0x052C, WPARAM(0xD), LPARAM(1), SMTO_NORMAL, 1000, None);
        let Some(worker) = FindWindowExW(Some(progman), None, w!("WorkerW"), None).ok().or_else(|| legacy_worker()) else { return };

        adopt(hwnd, worker);
        let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex | WS_EX_NOACTIVATE.0 as isize);   // 배경은 눌러도 앞으로 나오지 않게
        let mut pt = POINT { x, y };
        let _ = ScreenToClient(worker, &mut pt);
        let _ = SetWindowPos(hwnd, Some(HWND_TOP), pt.x, pt.y, w, h, SWP_NOACTIVATE | SWP_SHOWWINDOW);
    }
}

/// 24H2 이전: 아이콘 층을 품은 최상위 창 바로 다음 WorkerW
unsafe fn legacy_worker() -> Option<HWND> {
    let mut after: Option<HWND> = None;
    loop {
        let top = FindWindowExW(None, after, w!("WorkerW"), None).ok()?;
        if FindWindowExW(Some(top), None, w!("SHELLDLL_DefView"), None).is_ok() {
            return FindWindowExW(None, Some(top), w!("WorkerW"), None).ok();
        }
        after = Some(top);
    }
}

/// 바탕화면이 보이는가 (Lively 의 Grid 방식): 모니터에 24×15 점을 찍어 맨 위 창이 바탕화면인 점이
/// 5% 넘으면 보인다고 본다. 최대화한 창 하나뿐 아니라 여러 창이 나란히 덮은 경우도 가려진 것으로 친다
pub fn desktop_visible(mon: RECT, own: &[HWND]) -> bool {
    const COLS: i32 = 24;
    const ROWS: i32 = 15;
    let (w, h) = (mon.right - mon.left, mon.bottom - mon.top);
    let mut seen = 0;
    for r in 0..ROWS {
        for c in 0..COLS {
            let p = POINT { x: mon.left + w * (2 * c + 1) / (2 * COLS), y: mon.top + h * (2 * r + 1) / (2 * ROWS) };
            if is_desktop(unsafe { WindowFromPoint(p) }, own) {
                seen += 1;
            }
        }
    }
    seen * 20 > COLS * ROWS // 5%
}

fn is_desktop(hwnd: HWND, own: &[HWND]) -> bool {
    if hwnd.0.is_null() {
        return true;
    }
    unsafe {
        let top = GetAncestor(hwnd, GA_ROOT);
        if own.contains(&top) {
            return true;
        }
        let mut name = [0u16; 32];
        let n = GetClassNameW(top, &mut name) as usize;
        matches!(String::from_utf16_lossy(&name[..n]).as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd")
    }
}

/// 배터리로 돌고 있는가 (전원이 빠졌으면 계속 도는 애니메이션만 멈춘다)
pub fn on_battery() -> bool {
    let mut s = windows::Win32::System::Power::SYSTEM_POWER_STATUS::default();
    unsafe { windows::Win32::System::Power::GetSystemPowerStatus(&mut s).is_ok() && s.ACLineStatus == 0 }
}

// --- 잠금 해제 ---------------------------------------------------------------

static UNLOCK: OnceLock<Box<dyn Fn() + Send + Sync>> = OnceLock::new();
const WTS_SESSION_UNLOCK: usize = 0x8;

/// 잠금을 풀 때마다 `f` 를 부른다 (WM_WTSSESSION_CHANGE)
pub fn on_unlock(hwnd: HWND, f: impl Fn() + Send + Sync + 'static) {
    let _ = UNLOCK.set(Box::new(f));
    unsafe {
        let _ = SetWindowSubclass(hwnd, Some(session_proc), 2, 0);
        let _ = WTSRegisterSessionNotification(hwnd, NOTIFY_FOR_THIS_SESSION);
    }
}

unsafe extern "system" fn session_proc(hwnd: HWND, msg: u32, wp: WPARAM, lp: LPARAM, _id: usize, _data: usize) -> LRESULT {
    if msg == WM_WTSSESSION_CHANGE && wp.0 == WTS_SESSION_UNLOCK {
        if let Some(f) = UNLOCK.get() {
            f();
        }
    }
    DefSubclassProc(hwnd, msg, wp, lp)
}

// --- Satellite: 바탕화면 위에서 굴린 휠을 배경 창으로 ---------------------------------------
// 배경 창은 아이콘 목록 뒤에 있어 휠을 직접 받지 못한다. 저수준 훅으로 휠만 보고, 휠을 굴린 곳이 바탕화면
// (아이콘 목록·그 뒤 창)일 때만 알린다. 휠은 막지 않는다. 다른 창 위의 휠은 건드리지 않는다
static WHEEL: OnceLock<Box<dyn Fn(i32) + Send + Sync>> = OnceLock::new();
static CLICK: OnceLock<Box<dyn Fn() + Send + Sync>> = OnceLock::new();

/// 바탕화면을 왼쪽 단추로 누르면 `f` (휠과 같은 훅이 함께 본다 — `on_desktop_wheel` 이 훅을 건다). 누른 것은 막지 않는다
pub fn on_desktop_click(f: impl Fn() + Send + Sync + 'static) {
    let _ = CLICK.set(Box::new(f));
}

pub fn on_desktop_wheel(f: impl Fn(i32) + Send + Sync + 'static) {
    if WHEEL.set(Box::new(f)).is_err() {
        return;
    }
    std::thread::spawn(|| unsafe {
        let mut msg = MSG::default();
        if let Ok(hook) = SetWindowsHookExW(WH_MOUSE_LL, Some(wheel_proc), None, 0) {
            while GetMessageW(&mut msg, None, 0, 0).as_bool() {}
            let _ = UnhookWindowsHookEx(hook);
        }
    });
}

unsafe extern "system" fn wheel_proc(code: i32, wp: WPARAM, lp: LPARAM) -> LRESULT {
    let m = wp.0 as u32;
    if code >= 0 && (m == WM_MOUSEWHEEL || m == WM_LBUTTONDOWN) {
        let s = &*(lp.0 as *const MSLLHOOKSTRUCT);
        let hit = WindowFromPoint(s.pt);
        let mut buf = [0u16; 32];
        let n = GetClassNameW(hit, &mut buf).max(0) as usize;
        let cls = String::from_utf16_lossy(&buf[..n]);
        if matches!(cls.as_str(), "SysListView32" | "SHELLDLL_DefView" | "WorkerW" | "Progman") {
            if m == WM_LBUTTONDOWN {
                if let Some(f) = CLICK.get() {
                    f();
                }
            } else if let Some(f) = WHEEL.get() {
                f((s.mouseData >> 16) as u16 as i16 as i32);   // 위로 굴리면 +120
            }
        }
    }
    CallNextHookEx(None, code, wp, lp)
}

// --- 할 일 판: 바깥을 누르면 닫기 ---------------------------------------------------

// 위젯 창은 바탕화면(Progman)의 자식이라, 바탕화면이나 다른 창을 눌러도 웹 쪽에 blur 가 오지 않는다.
// 그래서 할 일 판이 열려 있는 동안만 저수준 마우스 훅을 걸어, 위젯 창(과 그 안의 WebView2 창) 밖에서
// 단추를 누르면 알린다. 누른 것은 막지 않는다 (바탕화면·다른 창은 평소처럼 눌린다).
// 위젯 창 안을 누른 것은 웹 쪽이 직접 받으므로 알리지 않는다
static OUTSIDE: OnceLock<Box<dyn Fn() + Send + Sync>> = OnceLock::new();
static OWN: AtomicIsize = AtomicIsize::new(0);
struct Watch {
    gen: u64,           // 켜고 끌 때마다 하나씩. 늦게 뜬 스레드가 이미 꺼진 것을 다시 걸지 않게
    tid: Option<u32>,   // 훅을 건 스레드
}
static WATCH: Mutex<Watch> = Mutex::new(Watch { gen: 0, tid: None });

/// `own`(위젯 창) 밖을 누르면 `f` 를 부르게 준비한다. 훅은 `watch_outside(true)` 로 건다
pub fn on_outside_click(own: HWND, f: impl Fn() + Send + Sync + 'static) {
    OWN.store(own.0 as isize, Ordering::Relaxed);
    let _ = OUTSIDE.set(Box::new(f));
}

/// 켜면 훅을 건 스레드를 띄우고 (이미 걸려 있으면 그대로), 끄면 그 스레드에 그만하라고 알린다
pub fn watch_outside(on: bool) {
    let mut w = WATCH.lock().unwrap();
    if !on {
        w.gen += 1;
        if let Some(tid) = w.tid.take() {
            unsafe {
                let _ = PostThreadMessageW(tid, WM_QUIT, WPARAM(0), LPARAM(0));
            }
        }
        return;
    }
    if w.tid.is_some() {
        return;
    }
    w.gen += 1;
    let gen = w.gen;
    drop(w);
    std::thread::spawn(move || unsafe {
        let mut msg = MSG::default();
        let _ = PeekMessageW(&mut msg, None, 0, 0, PM_NOREMOVE); // 메시지 줄을 먼저 만든다 (끄라는 신호를 받을 수 있게)
        {
            let mut w = WATCH.lock().unwrap();
            if w.gen != gen || w.tid.is_some() {
                return; // 그새 꺼졌거나 다른 스레드가 걸었다
            }
            w.tid = Some(GetCurrentThreadId());
        }
        // 저수준 훅은 건 스레드가 메시지를 돌려야 불린다
        if let Ok(hook) = SetWindowsHookExW(WH_MOUSE_LL, Some(mouse_proc), None, 0) {
            while GetMessageW(&mut msg, None, 0, 0).as_bool() {}
            let _ = UnhookWindowsHookEx(hook);
        }
        let mut w = WATCH.lock().unwrap();
        if w.tid == Some(GetCurrentThreadId()) {
            w.tid = None;
        }
    });
}

unsafe extern "system" fn mouse_proc(code: i32, wp: WPARAM, lp: LPARAM) -> LRESULT {
    if code >= 0 && matches!(wp.0 as u32, WM_LBUTTONDOWN | WM_RBUTTONDOWN | WM_MBUTTONDOWN | WM_XBUTTONDOWN) {
        let pt = (*(lp.0 as *const MSLLHOOKSTRUCT)).pt;
        let own = HWND(OWN.load(Ordering::Relaxed) as _);
        let hit = WindowFromPoint(pt);
        if !own.0.is_null() && hit != own && !IsChild(own, hit).as_bool() {
            if let Some(f) = OUTSIDE.get() {
                f();
            }
        }
    }
    CallNextHookEx(None, code, wp, lp)
}

// --- Glass: 마우스 자리를 배경 창으로 ------------------------------------------------------
// 배경 창은 아이콘 목록 뒤에 있어 마우스 움직임을 받지 못한다. Glass 테마가 켜져 있는 동안만 스레드 하나가
// 1초에 60번 커서 자리를 읽어, 바뀌었을 때만 알린다 (화면 픽셀). 훅이 아니라서 마우스 입력을 늦추지 않는다
static POINTER: OnceLock<Box<dyn Fn(i32, i32) + Send + Sync>> = OnceLock::new();
static POINTER_GEN: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

pub fn on_pointer(f: impl Fn(i32, i32) + Send + Sync + 'static) {
    let _ = POINTER.set(Box::new(f));
}

/// 켜면 커서를 읽는 스레드를 띄우고, 끄면 (또는 다시 켜면) 이전 스레드는 다음 차례에 스스로 끝난다
pub fn watch_pointer(on: bool) {
    let gen = POINTER_GEN.fetch_add(1, Ordering::SeqCst) + 1;
    if !on {
        return;
    }
    std::thread::spawn(move || {
        let mut last = POINT { x: i32::MIN, y: i32::MIN };
        while POINTER_GEN.load(Ordering::SeqCst) == gen {
            let mut p = POINT::default();
            if unsafe { GetCursorPos(&mut p) }.is_ok() && (p.x != last.x || p.y != last.y) {
                last = p;
                if let Some(f) = POINTER.get() {
                    f(p.x, p.y);
                }
            }
            std::thread::sleep(std::time::Duration::from_millis(16));
        }
    });
}
