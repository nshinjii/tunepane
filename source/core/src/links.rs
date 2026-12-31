//! Which addresses may open inside Tunepane. Everything else goes to the default browser.
use url::Url;

#[derive(Debug, PartialEq, Eq)]
pub enum Target {
    /// Load inside Tunepane.
    InApp,
    /// Hand to the default browser.
    Browser,
    /// Refuse: not a web address.
    Blocked,
}

pub fn classify(url: &Url) -> Target {
    if url.as_str() == "about:blank" {
        return Target::InApp;
    }
    let Some(host) = url.host_str() else {
        return Target::Blocked;
    };
    match url.scheme() {
        "https" if in_app_host(host) => Target::InApp,
        "https" | "http" => Target::Browser,
        _ => Target::Blocked,
    }
}

fn in_app_host(host: &str) -> bool {
    const EXACT: [&str; 4] = [
        "music.youtube.com",
        "www.youtube.com",
        "consent.youtube.com",
        "accounts.youtube.com",
    ];
    if EXACT.contains(&host) || host == "google.com" || host.ends_with(".google.com") {
        return true;
    }
    // Country sign-in hosts such as accounts.google.co.uk. The rest must look like a
    // country suffix, so accounts.google.evil.com does not pass.
    host.strip_prefix("accounts.google.").is_some_and(|rest| {
        let parts: Vec<&str> = rest.split('.').collect();
        let cc = |s: &str| s.len() == 2 && s.bytes().all(|b| b.is_ascii_lowercase());
        match parts.as_slice() {
            [a] => cc(a),
            ["co" | "com", b] => cc(b),
            _ => false,
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn c(s: &str) -> Target {
        classify(&Url::parse(s).unwrap())
    }

    #[test]
    fn music_and_sign_in_stay_in_app() {
        for u in [
            "https://music.youtube.com/library",
            "https://accounts.google.com/ServiceLogin",
            "https://accounts.google.co.uk/x",
            "https://accounts.google.de/x",
            "https://consent.youtube.com/m",
        ] {
            assert_eq!(c(u), Target::InApp, "{u}");
        }
    }

    #[test]
    fn lookalikes_and_other_sites_leave_the_app() {
        for u in [
            "https://accounts.google.evil.com/",
            "https://accounts.google.com.evil.io/",
            "https://music.youtube.com.evil.io/",
            "https://notgoogle.com/",
            "http://music.youtube.com/",
            "https://example.com/",
        ] {
            assert_eq!(c(u), Target::Browser, "{u}");
        }
    }

    #[test]
    fn non_web_schemes_are_blocked() {
        assert_eq!(c("file:///C:/Windows"), Target::Blocked);
        assert_eq!(c("javascript:alert(1)"), Target::Blocked);
        assert_eq!(c("ms-settings:privacy"), Target::Blocked);
    }
}
