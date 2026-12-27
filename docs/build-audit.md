# Local build audit

Checked 80 server-rendered pages and 56 tool destinations. Unique titles and descriptions, canonical and social URLs, social images, H1s, image alt attributes, structured data, visible FAQ parity, tool disclosures, navigation, internal links/fragments and sitemap inclusion passed. Checked 3332 internal links and 247 visible FAQ question/answer pairs. No duplicated title branding, unsupported aggregate ratings, or missing local /images/ screenshot references were found.

These are local production-server responses and transfer-size estimates, not browser or field performance measurements. Gzip is a reproducible local estimate; CDN compression/caching may differ.

| Route | HTML bytes | Initial JS bytes | Initial JS gzip estimate |
|---|---:|---:|---:|
| /image-tools/compress-image | 80093 | 1267304 | 406330 |
| /text-tools/word-counter | 72439 | 1232781 | 394899 |
| /dev-tools/json-schema | 74643 | 1246019 | 399680 |
| /dev-tools/json-formatter | 90791 | 1271890 | 406431 |
| /dev-tools/sql-formatter | 82030 | 1581353 | 491029 |

Client source maps are removed during this build. Initial-runtime module membership and subsequent runtime/network loading remain unverified; transfer-size estimates alone do not prove isolation.

No LCP/INP/CLS or network-payload outcome is inferred from these artifact sizes.
