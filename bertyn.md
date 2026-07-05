# CPU Profile

| Duration | Spans | Functions |
|----------|-------|-----------|
| 22.1s | 119 | 81 |

**Top 10:** `visit_recv_wait` 99.4%, `wait_with_piped_sync_output` 99.4%, `parse_lockfile` 0.2%, `resolve_lockfile` 0.1%, `populate_transitive_dependencies` 0.1%, `capture_scm_state` 0.1%, `build_http_client` 0.1%, `parse_package_jsons` 0.1%, `compile_globs` 0.1%, `hash_scope` 0.0%

## Hot Functions (Self Time)

| Self% | Self | Total% | Total | Function | Location |
|------:|-----:|-------:|------:|----------|----------|
| 99.4% | 21.9s | 99.4% | 21.9s | `visit_recv_wait` | `crates/turborepo-lib/src/task_graph/visitor/mod.rs:358` |
| 99.4% | 21.9s | 99.4% | 21.9s | `wait_with_piped_sync_output` | `crates/turborepo-process/src/child.rs:594` |

## Call Tree (Total Time)

| Total% | Total | Self% | Self | Function | Location |
|-------:|------:|------:|-----:|----------|----------|
| 99.5% | 22.0s | 0.0% | 9.3ms | `run` | `crates/turborepo-lib/src/run/mod.rs:857` |
| 99.4% | 21.9s | 0.0% | 3.7ms | `execute` | `crates/turborepo-engine/src/execute.rs:70` |
| 99.4% | 21.9s | 99.4% | 21.9s | `visit_recv_wait` | `crates/turborepo-lib/src/task_graph/visitor/mod.rs:358` |
| 99.4% | 21.9s | 0.0% | 1.5ms | `execute_task` | `crates/turborepo-task-executor/src/exec.rs:243` |
| 99.4% | 21.9s | 0.0% | 49us | `wait_with_piped_outputs` | `crates/turborepo-process/src/child.rs:562` |
| 99.4% | 21.9s | 99.4% | 21.9s | `wait_with_piped_sync_output` | `crates/turborepo-process/src/child.rs:594` |

## Function Details

### `visit_recv_wait`
`crates/turborepo-lib/src/task_graph/visitor/mod.rs:358` | Self: 99.4% (21.9s) | Total: 99.4% (21.9s) | Calls: 5

**Called by:**
- `run` (5)

### `wait_with_piped_sync_output`
`crates/turborepo-process/src/child.rs:594` | Self: 99.4% (21.9s) | Total: 99.4% (21.9s) | Calls: 1

**Called by:**
- `wait_with_piped_outputs` (1)

**Calls:**
- `start_shutdown` (1)

