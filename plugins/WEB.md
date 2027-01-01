# Browser contributions

Put a UTF-8 `ui.json` beside the entry assembly project in
`plugins/Bakabase.Plugins.External/<slug>/`. The packer writes it to the
archive root. `icon.png` in the same directory is optional. The plugin host
returns the JSON as `ui` in the active descriptor at `GET /plugins/descriptors`.
Rebuild, reinstall and restart after changing a package.

The web application reads version 1 declarations. It never imports JavaScript
from this file. Register the actual capability in the package, including the
corresponding runtime adapter if necessary. A declaration alone supplies no
server features. A missing or unsupported declaration falls back to the
plugin contract schemas where available.

## Example

A subscription contributor named `example.releases` can use the following
declaration. The optional Chinese labels follow the UI language. The number
field receives a JSON number and the comma-separated field writes a JSON array.

```json
{
  "version": 1,
  "subscriptions": {
    "example.releases": {
      "label": "New releases",
      "labelZh": "新作",
      "fields": [
        { "kind": 1, "key": "url", "required": true, "label": "Page URL", "labelZh": "页面地址" },
        { "kind": 1, "key": "keywords", "required": false, "label": "Keywords", "labelZh": "关键词", "csv": true, "defaultValueJson": "[]" },
        { "kind": 3, "key": "maxPages", "required": true, "label": "Pages", "labelZh": "页数", "minimum": 1, "maximum": 20, "defaultValueJson": "1" }
      ]
    }
  }
}
```

## Supported entries

- `subscriptions` maps server subscription kinds to editors. The site picker
  uses the plugin's registered site ID. `activities` does the same for workflow
  activities and accepts `category` values `transform` and `action`.
- An editor's `fields` follow the plugin form schema. Use integer field kinds
  1 for text, 3 for numbers, 4 for toggles, 5 for a single choice, and 6 for
  multiple choices. Choices use `value` and `label` strings. A field may
  supply `labelZh`, `descriptionZh` and `placeholderZh`. An empty list is
  valid for a target that needs no parameters. The host retains unknown
  properties when editing previously saved JSON. Always validate input in
  the runtime adapter too.
- `tasks` maps the persisted integer download task type to its controls.
  Each entry can include `input` (`key`, `keys`, `favorites`, or `none`),
  `optionalKeys`, `label`, `defaultValue`, `placeholder`, `ffmpeg` and an
  `icon` (`images`, `list`, `ranking`, `search`, or `star`). Set `optionalKeys`
  when the runtime can derive a default for a keyless feed. `torrent`,
  `openTarget`, `scriptHint` and `developing` are optional plugin-wide flags.
- `providerId` identifies the acquisition method in the server's source
  catalog. `domains` and `sharingDomains` are lists of hostnames for link
  classification. `groups` assigns an enhancer to resource profile groups.
  An external enhancer with no group declaration appears in General.
- `sourceUrl` is an HTTPS template with one `{key}` placeholder.
  `keyFormat` accepts `numberAndToken` (a decimal integer, a slash and a
  Latin alphanumeric token) or `prefixedNumber` (a prefix in `keyPrefixes`
  and a decimal integer). The app rejects arbitrary URLs supplied as keys.
- Existing installations can use the host's compatibility editors for
  accounts, request settings, torrents and local files. `editor` and
  `library` select the appropriate controls for the corresponding registered
  binding. New providers should normally supply their own configuration
  through the plugin contract. The legacy settings API remains the source
  of truth for existing downloader credentials.

The integration tests in `src/web/src/__tests__/pluginContributions.test.tsx`
read these files from the checkout, outside the browser bundle. They cover
activation and removal, saved target compatibility, source links and task IDs.
