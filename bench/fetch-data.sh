#!/usr/bin/env bash
# Fetch the real-world public files the benchmark uses into bench/data/ (gitignored, never redistributed) and verify checksums.
# Sources are US-government or NASA publications plus one archive.org scan. Files are untrusted: only read them with the tools under test.
set -euo pipefail
cd "$(dirname "$0")"
D=data; UA="atk-bench-fetch"
dl() { mkdir -p "$D/$1"; [ -s "$D/$1/$2" ] || curl -sSL -m 600 -A "$UA" -o "$D/$1/$2" "$3"; }
dl nist sp800-53r5.pdf https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-53r5.pdf
dl irs i1040gi.pdf https://www.irs.gov/pub/irs-pdf/i1040gi.pdf
dl scan constitution.pdf https://archive.org/download/constitutionofuni00unit/constitutionofuni00unit.pdf
dl nyc311 311.csv 'https://data.cityofnewyork.us/resource/erm2-nwe9.csv?$limit=100000&$order=unique_key'
dl census co-est2024-pop.xlsx https://www2.census.gov/programs-surveys/popest/tables/2020-2024/counties/totals/co-est2024-pop.xlsx
dl census SUB-IP-EST2024-POP.xlsx https://www2.census.gov/programs-surveys/popest/tables/2020-2024/cities/totals/SUB-IP-EST2024-POP.xlsx
dl nasa PIA18033.jpg 'https://images-assets.nasa.gov/image/PIA18033/PIA18033~orig.jpg'
(cd "$D" && sha256sum -c ../DATA.sha256)
