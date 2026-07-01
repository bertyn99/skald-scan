# CPU Profile

| Duration | Spans | Functions |
|----------|-------|-----------|
| 798.1s | 389 | 90 |

**Top 10:** `visit_recv_wait` 100.0%, `wait_with_piped_sync_output` 100.0%, `parse_lockfile` 0.0%, `populate_transitive_dependencies` 0.0%, `resolve_lockfile` 0.0%, `build_http_client` 0.0%, `parse_package_jsons` 0.0%, `capture_scm_state` 0.0%, `compile_globs` 0.0%, `persist_screen` 0.0%

## Hot Functions (Self Time)

| Self% | Self | Total% | Total | Function | Location |
|------:|-----:|-------:|------:|----------|----------|
| 100.0% | 798.0s | 100.0% | 798.0s | `visit_recv_wait` | `crates/turborepo-lib/src/task_graph/visitor/mod.rs:358` |
| 100.0% | 798.0s | 100.0% | 798.0s | `wait_with_piped_sync_output` | `crates/turborepo-process/src/child.rs:594` |

## Call Tree (Total Time)

| Total% | Total | Self% | Self | Function | Location |
|-------:|------:|------:|-----:|----------|----------|
| 100.0% | 798.0s | 0.0% | 41us | `run` | `crates/turborepo-lib/src/run/mod.rs:857` |
| 100.0% | 798.0s | 0.0% | 221us | `execute_visitor` | `crates/turborepo-lib/src/run/mod.rs:634` |
| 100.0% | 798.0s | 0.0% | 1.4ms | `visit` | `crates/turborepo-lib/src/task_graph/visitor/mod.rs:315` |
| 100.0% | 798.0s | 0.0% | 113us | `execute_task` | `crates/turborepo-task-executor/src/exec.rs:243` |
| 100.0% | 798.0s | 100.0% | 798.0s | `visit_recv_wait` | `crates/turborepo-lib/src/task_graph/visitor/mod.rs:358` |
| 100.0% | 798.0s | 0.0% | 10us | `wait_with_piped_outputs` | `crates/turborepo-process/src/child.rs:562` |
| 100.0% | 798.0s | 100.0% | 798.0s | `wait_with_piped_sync_output` | `crates/turborepo-process/src/child.rs:594` |

## Function Details

### `visit_recv_wait`
`crates/turborepo-lib/src/task_graph/visitor/mod.rs:358` | Self: 100.0% (798.0s) | Total: 100.0% (798.0s) | Calls: 2

**Called by:**
- `visit` (2)

### `wait_with_piped_sync_output`
`crates/turborepo-process/src/child.rs:594` | Self: 100.0% (798.0s) | Total: 100.0% (798.0s) | Calls: 1

**Called by:**
- `wait_with_piped_outputs` (1)

**Calls:**
- `scroll_terminal_output` (47)
- `process_output` (24)

