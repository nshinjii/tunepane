//! Tries a plugin file without opening Tunepane: cargo run -p byco-core --example plugin -- my.tunepane-plugin
//! Plays two made-up songs of a few seconds each and prints what the plugin does. Options
//! have their defaults unless given as JSON after the file's name.
use byco_core::{addons::{Addon, Running}, now::Now};
use serde_json::{Map, Value};
use std::{thread::sleep, time::Duration};

fn main() {
    let mut args = std::env::args().skip(1);
    let file = args.next().expect("the plugin's file name");
    let addon = match Addon::parse(&std::fs::read_to_string(file).expect("a readable file")) {
        Ok(a) => a,
        Err(e) => {
            println!("Refused: {e}");
            std::process::exit(1);
        }
    };
    let mut options: Map<String, Value> = addon.options.iter().map(|o| (o["key"].as_str().unwrap().into(), o["default"].clone())).collect();
    if let Some(given) = args.next() {
        options.extend(serde_json::from_str::<Map<String, Value>>(&given).expect("options as JSON"));
    }
    println!("{} {}, allowed: {:?}", addon.name, addon.version, addon.permissions);
    let song = |id: &str, title: &str| Now { id: id.into(), title: title.into(), artist: "Some Band".into(), duration: 200.0, position: 58.0, volume: 80.0, playing: true, ..Default::default() };
    let plugin = Running::start(addon, options, song("aaaaaaaaaaa", "First song"), |e| println!("{e:?}"));
    sleep(Duration::from_millis(3300));
    plugin.tell(&song("bbbbbbbbbbb", "Second song"));
    sleep(Duration::from_millis(1300));
}
