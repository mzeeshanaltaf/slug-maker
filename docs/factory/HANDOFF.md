# Hand-off

What each merged slice built, newest last. The driver appends the builder's hand-off here
after it merges a slice; every fresh builder reads this file before starting. Do not edit
earlier entries; correct them with a new one.

Entry format (written by the driver):

```
## S-1.1 <slice title> (merged YYYY-MM-DD, <short sha>)
**Built:** what now exists and where (key files).
**Contracts:** routes, schemas, env var names, CLI flags added or changed.
**Gotchas:** traps the next builder should know about.
```
