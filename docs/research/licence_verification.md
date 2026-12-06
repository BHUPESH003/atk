# Licence and maintenance verification of candidate wrapped tools (checked 2026-12-05)

Method: GitHub API (repos, releases/latest, tags, license endpoint; `pushed_at` used as last-push proxy, not strictly last commit), raw LICENSE/COPYING files, PyPI JSON, poppler GitLab API, ghostscript.com and ffmpeg.org pages. "Bundle" notes are my reading of licence text, not legal advice; marked as Inference.

## Which can be bundled in our own permissively-licensed image vs subprocess-only?

### Takeaway
Permissive (MIT/Apache/BSD/MPL/Unlicense) tools can be bundled and linked. GPL/AGPL tools (poppler, pandoc, exiftool, Ghostscript, PyMuPDF, TruffleHog, LibreOffice-if-GPL, GPL-built ffmpeg) should be invoked as separate subprocess executables, never linked. An image that ships them must still offer their source and licence text. LGPL libs (libvips, 7-zip, LGPL ffmpeg) may be dynamically linked or called as subprocesses.

### Cited Findings
Permissive, safe to bundle/link:
- qpdf: Apache-2.0 (GitHub licence field). Release v12.4.3, 2026-12-05; pushed 2026-12-05 — [repo](https://github.com/qpdf/qpdf)
- pdfium binaries: MIT; chromium/8193, 2026-11-30; pushed 2026-12-02 — [pdfium-binaries](https://github.com/bblanchon/pdfium-binaries). PDFium itself is described as "liberal-licensed" by pypdfium2 — [README](https://github.com/pypdfium2-team/pypdfium2/blob/main/README.md)
- pypdfium2: "Apache-2.0 / BSD-3-Clause" per README (GitHub shows none). Release 5.15.2, 2026-11-09; pushed 2026-12-01 — [README](https://raw.githubusercontent.com/pypdfium2-team/pypdfium2/main/README.md), [repo](https://github.com/pypdfium2-team/pypdfium2). Bundled PDFium third-party licences live in the BUILD_LICENSES dir (not read).
- pdfplumber: MIT; v0.11.11, 2026-11-21 — [repo](https://github.com/jsvine/pdfplumber)
- camelot: MIT; v2.2.0, 2026-11-21; pushed 2026-11-28 — [repo](https://github.com/camelot-dev/camelot)
- docling: MIT; v2.156.0, 2026-12-02; pushed 2026-12-04 — [repo](https://github.com/docling-project/docling)
- OCRmyPDF: MPL-2.0 (file-level copyleft; fine to use unmodified); v17.15.0, 2026-12-05 — [repo](https://github.com/ocrmypdf/OCRmyPDF)
- tesseract: Apache-2.0; 5.5.5, 2026-11-26; pushed 2026-12-03 — [repo](https://github.com/tesseract-ocr/tesseract)
- whisper.cpp: MIT; v1.9.6, 2026-11-23; pushed 2026-12-01 — [repo](https://github.com/ggml-org/whisper.cpp)
- faster-whisper: MIT; v1.2.1, 2025-10-31 (about 13 months old; last push 2026-11-25 so code still active) — [repo](https://github.com/SYSTRAN/faster-whisper)
- sharp: Apache-2.0; v0.35.6, 2026-11-28 — [repo](https://github.com/lovell/sharp)
- ImageMagick: custom "ImageMagick License" (Apache-2.0-derived, permissive, requires acknowledgement); 7.1.2-36, 2026-11-16 — [LICENSE](https://raw.githubusercontent.com/ImageMagick/ImageMagick/main/LICENSE), [repo](https://github.com/ImageMagick/ImageMagick)
- DuckDB: MIT; v2.0.1, 2026-11-20 — [repo](https://github.com/duckdb/duckdb)
- jq: MIT-style COPYING (GitHub says "Other"); docs under CC BY 3.0; jq-1.8.2, 2026-06-20 (5.5 months); pushed 2026-12-05 — [COPYING](https://raw.githubusercontent.com/jqlang/jq/master/COPYING)
- qsv: MIT (COPYING says previously Unlicense+MIT, now MIT); 30.0.0, 2026-11-30 — [COPYING](https://raw.githubusercontent.com/dathere/qsv/master/COPYING). Not verified: licences of qsv's optional bundled/feature dependencies.
- xsv: Unlicense; ARCHIVED; last release 0.13.0 on 2018-05-12; last push 2025-04-24 — [repo](https://github.com/BurntSushi/xsv)
- Miller: BSD-2-Clause; v6.23.1, 2026-11-28 — [LICENSE.txt](https://raw.githubusercontent.com/johnkerl/miller/main/LICENSE.txt)
- gitleaks: MIT; v8.30.1, 2026-03-21 (about 8.5 months); pushed 2026-11-25 — [repo](https://github.com/gitleaks/gitleaks)
- Presidio: MIT; repo now at data-privacy-stack/presidio (microsoft/presidio resolved there); 2.2.366, 2026-10-27; pushed 2026-11-28 — [repo](https://github.com/data-privacy-stack/presidio)
- trafilatura: Apache-2.0; v2.4.0, 2026-11-23 — [repo](https://github.com/adbar/trafilatura)
- Playwright: Apache-2.0; v1.65.2, 2026-12-01. Downloaded browser binaries carry their own licences (not verified) — [repo](https://github.com/microsoft/playwright)
- python-docx: MIT; v1.2.0 released 2025-06-16 on PyPI/GitHub tags; last commit on default branch 2025-06-16 (repo pushed_at 2026-08-01 but no newer commit or release found) — [PyPI](https://pypi.org/pypi/python-docx/json), [repo](https://github.com/python-openxml/python-docx)
- openpyxl: MIT (PyPI classifier); 3.1.5, 2024-06-28 — [PyPI](https://pypi.org/pypi/openpyxl/json). Source is hosted on Heptapod, not GitHub; its repo was not checked.
- libarchive: COPYING says per-file statements control, some files public domain, bulk is BSD-style (full text checked only partially, name "BSD-2" not confirmed verbatim); v3.8.11, 2026-10-30 — [COPYING](https://raw.githubusercontent.com/libarchive/libarchive/master/COPYING)

LGPL (dynamic link or subprocess; static linking triggers relink obligations):
- libvips: LGPL-2.1; v8.19.0, 2026-11-30 — [repo](https://github.com/libvips/libvips)
- 7-Zip: GNU LGPL for most files, unRAR code under LGPL plus "unRAR licence restriction" (cannot be used to recreate the RAR compression algorithm); BSD/public-domain for a few files; 26.06, 2026-11-07 — [License.txt](https://raw.githubusercontent.com/ip7z/7zip/main/DOC/License.txt)
- FFmpeg: mostly LGPL v2.1+; optional parts are GPL v2+ and enabled only with `--enable-gpl` (then the whole build is GPL v2+) — [LICENSE.md](https://raw.githubusercontent.com/FFmpeg/FFmpeg/master/LICENSE.md). Releases: 9.1 (2026-11-20), 9.0.3 (2026-11-28), 8.1.4 (2026-11-30) — [ffmpeg.org](https://ffmpeg.org/download.html). The rest of the GPL part list (e.g. libx264, `--enable-nonfree`) was cut off in my read; not verified.

GPL/AGPL (subprocess only, ship source offer if redistributed):
- poppler: GPL ("licensed under the GPL, not the LGPL, so programs which call Poppler must be licensed under the GPL as well"; COPYING is GPLv2); poppler-26.12.0, 2026-12-03; last commit 2026-12-03 — [README](https://gitlab.freedesktop.org/poppler/poppler/-/raw/master/README.md), [tags API](https://gitlab.freedesktop.org/api/v4/projects/poppler%2Fpoppler/repository/tags?per_page=2)
- pandoc: GPL-2.0; 3.14, 2026-11-12 — [repo](https://github.com/jgm/pandoc)
- exiftool: LICENSE file is GPL v3 text (GitHub: GPL-3.0). I did not read its README for the dual "Perl Artistic or GPL" statement, so that is unverified. Latest tag 13.65, 2026-12-03 (GitHub releases endpoint empty; tags only) — [repo](https://github.com/exiftool/exiftool)
- Ghostscript: "available under both an Open Source AGPL license and Commercial license" — [ghostscript.com](https://www.ghostscript.com/releases/gsdnld.html). Latest GitHub download release gs10080, 2026-09-08 (my parsing; the page's own version string was JS-generated); ghostpdl pushed 2026-12-03 — [ghostpdl-downloads](https://github.com/ArtifexSoftware/ghostpdl-downloads/releases). ghostpdl LICENSE file text calls the code "GPL Ghostscript" and mentions AGPL only for fonts/CMaps, so the file alone is ambiguous; the official page is the clearer source.
- LibreOffice: GitHub reports GPL-3.0 for the core repo; README says it is "based on copyleft licenses" — [README](https://raw.githubusercontent.com/LibreOffice/core/master/README.md). My fetch of libreoffice.org licences page did not show MPL text, so "MPL-2.0 for new code" is UNVERIFIED. Treat as subprocess-only (`soffice --headless`). Core repo active (last commit 2026-12-05); a latest-release version was not obtained.

### Inferences
- Linking poppler, Ghostscript, PyMuPDF, exiftool code into our code would pull it under (A)GPL; calling `pdftotext`, `gs`, `exiftool`, `pandoc`, `soffice` as separate processes is the standard safe pattern. AGPL network clause matters only if we modify and offer the AGPL program over a network; unmodified subprocess use still requires us to offer source of the binary we ship.
- Prefer permissive replacements for PDF work: pypdfium2/pdfium (render), qpdf (structure), pdfplumber (text/tables), tesseract (OCR) cover most poppler/Ghostscript functions.
- For ffmpeg use an LGPL build (no `--enable-gpl`, no libx264/libx265) if distributing in the image.

### Gaps
- Exact licence-file text not read for: qsv dependencies, libarchive (name), 7-Zip beyond header, Playwright browsers, PDFium BUILD_LICENSES, LibreOffice (MPL claim), exiftool README dual licence.
- No legal review; combined image-level obligations depend on distribution model.

## Confirm AGPL status of PyMuPDF, TruffleHog, MinerU

### Takeaway
PyMuPDF and TruffleHog are AGPL-3.0 per GitHub's licence detection. MinerU is NOT plain AGPL now; its LICENSE.md is Apache-2.0 plus additional terms.

### Cited Findings
- PyMuPDF: AGPL-3.0 (GitHub licence field); release 2.2, 2026-11-25; pushed 2026-12-04 — [repo](https://github.com/pymupdf/PyMuPDF). I did not read the LICENSE text or confirm the Artifex commercial option on a primary page here.
- TruffleHog: AGPL-3.0 (GitHub licence field); v3.100.1, 2026-11-23; pushed 2026-12-04 — [repo](https://github.com/trufflesecurity/trufflehog). LICENSE text not read.
- MinerU: LICENSE.md titled "MinerU Open Source License": Apache License 2.0 plus extra terms: (1) commercial use free unless you and affiliates exceed 100 million MAU or USD 20 million monthly revenue, then a separate licence is required; (2) online services built on it must prominently state MinerU is used; (3) breach terminates the licence. GitHub shows NOASSERTION. Release mineru-4.3.0, 2026-12-01 — [LICENSE.md](https://raw.githubusercontent.com/opendatalab/MinerU/master/LICENSE.md), [repo](https://github.com/opendatalab/MinerU). Older MinerU versions were AGPL in my background knowledge; not verified here.

### Inferences
- MinerU is source-available with conditions, not OSI-permissive; avoid bundling in a permissive-licensed image without legal sign-off.

### Gaps
- Dependency licences of MinerU models/weights not checked.

## Which are unmaintained (no release in 12+ months)?

### Takeaway
Clearly stale: xsv (archived, 2018 release), openpyxl (3.1.5, June 2024), python-docx (1.2.0, June 2025, no later commit seen). Borderline: faster-whisper (last release 2025-10-31, ~13 months, but pushed 2026-11-25). Everything else released within the last ~9 months.

### Cited Findings
- xsv: archived, last release 2018-05-12 — [repo](https://github.com/BurntSushi/xsv)
- openpyxl: last PyPI release 2024-06-28 (~29 months) — [PyPI](https://pypi.org/pypi/openpyxl/json)
- python-docx: last release 2025-06-16 (~17.5 months) — [PyPI](https://pypi.org/pypi/python-docx/json)
- faster-whisper: v1.2.1, 2025-10-31 (~13 months) — [repo](https://github.com/SYSTRAN/faster-whisper)
- Oldest in-window releases: jq-1.8.2 (2026-06-20), gitleaks v8.30.1 (2026-03-21), Ghostscript gs10080 (2026-09-08). All others released Oct–Dec 2026 (versions above).
- Last-push dates all within the last ~2 weeks except xsv (2025-04-24), pdfplumber (2026-11-21), python-docx (2026-08-01, non-code push), 7-Zip (2026-11-07).

### Inferences
- qsv is the maintained successor to xsv; openpyxl and python-docx are stable but effectively dormant; consider XlsxWriter/docx alternatives only if features are needed (not researched).

### Gaps
- Exact last-commit dates not fetched for each repo (pushed_at used). openpyxl Heptapod repo activity, Ghostscript's canonical git (git.ghostscript.com), and LibreOffice latest release version not checked. Presidio and Playwright had no release-age concerns. Dates are as returned by the APIs in this environment.
