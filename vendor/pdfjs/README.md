# Mozilla PDF.js 6.5.438

Unmodified `legacy/build/pdf.min.mjs` and `legacy/build/pdf.worker.min.mjs`
from the pinned `pdfjs-dist@6.5.438` npm tarball, deterministically compressed
with `gzip -nc`. License: Apache 2.0 (see LICENSE).
Package integrity: sha512-vg8Pw1x+AFKy4AMDvhuWl5cOYV8d698UoEANoFFhc79hqXDnZQqnOXoxw3HG907WHOg1JYOvLhP756boddFxpA==.

The browser loads both modules from this worker's own origin. The PDF itself is
passed as bytes to a local Web Worker, never to a URL or remote service.
