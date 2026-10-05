//! 창을 바탕화면(Progman)의 자식 창으로 붙인다.
//!
//! 바탕화면의 일부가 되므로 다른 창이 덮으면 가려지고, 최소화하거나 Win+D 로
//! 바탕화면을 보면 같이 보인다. 아이콘 층(SHELLDLL_DefView)보다 위에 두어 마우스를 받는다.
//! 자식 창이라 작업표시줄·Alt+Tab 에도 나오지 않는다.
//!
//! "항상 맨 아래 창 + Win+D 때 topmost" 방식은 Win11(26200)에서 Win+D 뒤에 보이지 않아 버렸다.
use std::sync::OnceLock;

use windows::core::w;
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
use windows::Win32::System::RemoteDesktop::{WTSRegisterSessionNotification, NOTIFY_FOR_THIS_SESSION};
use windows::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
use windows::Win32::Graphics::Gdi::{RedrawWindow, ScreenToClient, RDW_ALLCHILDREN, RDW_ERASE, RDW_INVALIDATE, RDW_UPDATENOW};
use windows::Win32::UI::WindowsAndMessaging::*;

pub fn attach(hwnd: HWND) {
    unsafe {
        let Ok(progman) = FindWindowW(w!("Progman"), None) else { return };
        let style = GetWindowLongPtrW(hwnd, GWL_STYLE);
        SetWindowLongPtrW(hwnd, GWL_STYLE, (style & !(WS_POPUP.0 as isize)) | WS_CHILD.0 as isize);
        let _ = SetParent(hwnd, Some(progman));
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
