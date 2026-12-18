# Third-Party Licenses

This project is distributed under the **GNU General Public License v2.0** (see `LICENSE`) because the black-and-white image tracer incorporates Potrace (GPLv2). The following third-party components are bundled in this repository and remain under their respective licenses.

| Component | Version | License | Copyright / Author | Location |
|---|---|---|---|---|
| Potrace (via `esm-potrace-wasm`) | 0.5.1 | **GPL-2.0** | Peter Selinger; ESM/WASM port by Thomas Steiner and contributors | `tools/image-to-svg/vendor/potrace-0.5.1/` |
| VTracer (`vtracer-browser`) | 0.0.3 | **MIT** | visioncortex project; wrapper by zxdstyle | `tools/image-to-svg/vendor/vtracer-0.0.3/` |
| SVGO | 4.1.0 | **MIT** | SVG Optimizer authors and contributors | `tools/svg-optimizer/vendor/svgo-4.1.0/` |
| JSZip | 3.10.2 | **MIT** (or GPLv3) | Stuart Knightley and contributors | `tools/image-compressor/vendor/jszip-3.10.2/` |
| qrcode-generator | 2.0.4 | **MIT** | Copyright © 2009 Kazuhiko Arase | `assets/vendor/qrcode-2.0.4/` |

License texts are stored alongside each vendored package. Where a package does not include a separate license file, the full MIT license text applies:

```
MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## GPLv2 compliance notes

Because Potrace is licensed under GPLv2:

- The site source code is released under GPLv2 and kept publicly available.
- Potrace's copyright notice and license are preserved in `tools/image-to-svg/vendor/potrace-0.5.1/LICENSE`.
- Corresponding source for the WASM build is the `esm-potrace-wasm` package (Potrace C source plus build scripts) published by its authors.
- Do not add dependencies under licenses incompatible with GPLv2 (for example Apache-2.0) without reviewing compatibility. MIT and Unlicense dependencies currently used are compatible.
