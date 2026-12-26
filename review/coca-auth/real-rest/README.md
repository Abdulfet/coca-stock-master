# Fictional CocaStock Auth/REST reference harness
The included fixture uses a fictional demo_adapter schema and invented records. It tests the same newly designed RPC interface against a real disposable local Supabase stack, never any existing application's schema, database rows or private function definitions. Old RPCs here are deliberately minimal tripwires and not actual operational implementations.

Run locally with Docker, Supabase CLI 3.8.0, Node 22+:

    bash run.sh /absolute/path/to/synthetic-workspace-reference.sql

The reference SQL refuses to apply without an explicitly set local review-only flag. This harness verifies that refusal and then sets the flag only inside the uniquely named disposable stack. It never links a hosted project. Tests create real Auth users with random credentials in the isolated stack, exercise tenant roles and session boundaries, and destroy the stack afterwards.

Passing verifies the fictional reference design, not deployed ERP compatibility, actual stock writes, production identity providers, restore readiness, or permission to enable modern mode. Production and the real private adapter remain untouched.
