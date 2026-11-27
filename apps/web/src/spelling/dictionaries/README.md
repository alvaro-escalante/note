# Spelling dictionaries

Hunspell dictionaries bundled with the app, served as local files and loaded
by `spell.worker.ts` on first use.

| Folder | Source                                               | Licence (see `LICENSE`)        |
| ------ | ---------------------------------------------------- | ------------------------------ |
| `en`   | `dictionary-en` 4.0.0 (wooorm, SCOWL)                | MIT AND BSD                    |
| `es`   | `dictionary-es` 4.0.0 (wooorm, RLA-ES / LibreOffice) | GPL-3.0 OR LGPL-3.0 OR MPL-1.1 |

The engine is `hunspell-wasm` 0.3.0, a WebAssembly build of Hunspell
(LGPL-2.0 OR GPL-2.0 OR MPL-1.1); its licence texts are in
`../licenses/hunspell-wasm`.
