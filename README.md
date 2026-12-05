# Z3EM_EGY Valenced Plugins

My plugins for [Valenced](https://valenced.app).

Add this repository in the app: **Settings -> Valenced -> Plugins -> gear icon -> add repository URL**, then paste:

```
https://github.com/Z3EM99/valenced-plugins
```

Valenced reads the plugin list from GitHub Pages and checks for updates at most once an hour.

## Plugins

### Muted Folder Mentions

`com.z3em99.muted-folder-mentions` - hides the mention count on muted servers that sit inside a folder, on the server icon and on the folder icon.

Settings for the plugin:

- **Hide mention count** (on by default)
- **Also hide the unread dot** (off by default)

## Layout

Each folder under `plugins/` is one plugin. A plugin is JS-only when it has only a JS entry file, and native when it has a `src/main` folder. Each release builds the plugins and publishes them to the `gh-pages` branch, which serves the plugin index and the ZIP files.
