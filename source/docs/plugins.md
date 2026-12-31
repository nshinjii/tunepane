# Making plugins, looks and catalogues for Tunepane

## A plugin

One JSON file, named like `my-plugin.tunepane-plugin`:

```json
{
  "tunepanePlugin": 1,
  "id": "loud-choruses",
  "name": "My plugin",
  "author": "You",
  "description": "What it does, in a sentence.",
  "version": "1.0",
  "permissions": ["control"],
  "options": [
    { "key": "level", "label": "Volume", "type": "range", "min": 0, "max": 100, "step": 5, "default": 60, "unit": "%" }
  ],
  "code": "tunepane.on('song', () => tunepane.volume(tunepane.option('level')));"
}
```

- `id`: small letters, numbers and hyphens, up to 40. It must stay the same between versions.
- `version`: up to three numbers, such as `1.2.0`. A higher one counts as an update.
- `options`: types are `range`, `toggle`, `text` and `select` (with `choices`, a list of `value` and `label`). The plugin restarts when one changes.
- The whole file can be up to 256 KB.

### What the code can use

It runs in a small JavaScript engine inside Tunepane, not in a browser. There is no page, internet, file, timer or account to reach. There is only `tunepane`:

| | |
| --- | --- |
| `tunepane.now` | The song: `id`, `title`, `artist`, `album`, `art`, `duration`, `position`, `playing`, `volume` |
| `tunepane.on(what, f)` | `song` (a new one), `play`, `pause`, and `second` (each second while playing). `f` gets the song |
| `tunepane.option(key)` | A setting |
| `tunepane.status(text)` | A line on the plugin's card |
| `tunepane.play()` `pause()` `next()` `previous()` `seek(seconds)` `volume(percent)` | Needs `control`. At most 10 skips in 10 seconds |
| `tunepane.notify(title, text)` | Needs `notify`. At most one every 5 seconds |
| `tunepane.css(text)` | Needs `look`. Replaces what it sent before |

A plugin is stopped if it takes more than a quarter of a second to react, uses over 8 MB, or fails.

Try one without opening Tunepane:

```
cargo run -p byco-core --example plugin -- my-plugin.tunepane-plugin
```

## A look

A plugin with `"permissions": ["look"]`, a `css` field and no `code`. CSS can't load anything from the internet.

## A theme

Make it in Tunepane under Themes, then choose Export theme.

## A catalogue

A list of any of these, at an `https` address. People add it in the Marketplace by pasting that address. Links can be relative to the catalogue.

```json
{
  "tunepaneCatalogue": 1,
  "name": "My catalogue",
  "items": [
    { "type": "plugin", "name": "My plugin", "author": "You", "description": "What it does.", "version": "1.0", "url": "my-plugin.tunepane-plugin" }
  ]
}
```

`type` is `theme`, `plugin` or `look`. Any place that serves plain files works, such as a public GitHub repository through its `raw.githubusercontent.com` addresses.
