## Why

The API configuration declares workers_dev twice with conflicting values. Strict inventory readers reject the file and other readers may disagree about which public hostname to serve.

## What Changes

- Preserve the two published API hosts and disabled preview URLs with one unambiguous switch.
- Require a local regression check for the public routing contract. Keep application code and production settings unchanged.
