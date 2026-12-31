//! Runs the remote and overlay on this PC with a made-up song, for working on their pages.
use byco_core::{now::Now, server::Server};
fn main() {
    let server = Server::start(26539, false, "test".into(), |a| println!("{a:?}")).unwrap();
    server.publish(&Now { title: "A made-up song with quite a long name".into(), artist: "Somebody".into(), art: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg".into(), playing: true, duration: 200.0, position: 60.0, volume: 70.0, ..Default::default() });
    println!("http://127.0.0.1:26539/remote?key=test");
    std::thread::park();
}
