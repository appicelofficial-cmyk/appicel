# Re-enter the three sandbox keys

From the repository root, run:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .local-stripe-sandbox/update-keys.ps1
```

For clipboard input instead, use:

```powershell
powershell -NoProfile -STA -ExecutionPolicy Bypass -File .local-stripe-sandbox/update-keys.ps1 -Clipboard
```

After each named field's prompt, copy that field's key, return to the terminal, and press **Enter only**. Do not paste into the prompt. The confirmation prompt hides accidental input and refuses to read the clipboard unless the submitted line is empty. Each confirmation authorizes one local snapshot and a comparison before clearing; there is no clipboard polling. Loading the helper never reads the clipboard.

Only character count and fixed format/project/role results are displayed. Invalid entries retry the same field. The clipboard is cleared after each snapshot, including rejected entries, only when its current Unicode text exactly matches the snapshot; comparison and clearing hold the same clipboard lock. If the contents changed, they are retained. A clipboard access/clear failure stops the update and preserves original settings. No key or JWT fragment is printed, and whitespace is not silently trimmed. All three entries and the full retained configuration must pass before saving. Supabase project/role checks use the existing offline guard. Stripe project is displayed as `NOT_CHECKED_OFFLINE` and role as `NOT_APPLICABLE`; the existing test-only secret format remains mandatory.

The script asks for exactly three hidden entries:

- `NEXT_PUBLIC_SUPABASE_ANON_KEY`: the appicel-test Supabase **Legacy anon JWT API key**.
- `SUPABASE_SERVICE_ROLE_KEY`: the same project's **Legacy service_role JWT API key**.
- `STRIPE_SECRET_KEY`: the appicel Stripe sandbox's **secret API key**, in the required `sk_test_` format.

Supabase database passwords and new-format publishable/secret API keys are different credentials and are rejected. Never paste values into chat, command arguments, or logs. Ctrl+C cancels input.

The existing sandbox guard validates the full candidate configuration offline before any secret is written. Its fixed Supabase project and roles, test-only Stripe format, and existing webhook/admin rules remain in force. An empty webhook secret remains permitted before listener setup. Offline JWT checks inspect project/role claims; they do not authenticate signatures or contact either service.

The script requires Git exclusion, untracked settings, and access limited to the current Windows user, SYSTEM, or Administrators. It preserves the existing ACL, writes a protected temporary sibling, and replaces settings atomically after checking that the original bytes have not changed. Validation failures and cancellation before replacement preserve the original file. The webhook and admin settings are retained. No plaintext backup, environment-file access, listener, payment, or database operation is involved.

The prepared metadata fix checks both the directory and file through metadata-only handles that do not follow reparse points. Regular objects and known Microsoft cloud-placeholder tags are distinguished from junctions, symbolic links, and unknown reparse handlers. Cloud objects with offline/recall flags stay blocked; the script does not fetch their contents. The original ACL allowlist stays enforced, and owners/inheritance are reported by the metadata diagnostic without changing permissions. A directory's read-only attribute is informational on Windows; a read-only settings file stays blocked. The fix must be deployed together with `sandbox-metadata.ps1`; this diagnostic task does not deploy it or change live ACLs.

Failure output contains only a fixed stage name. `candidate-validation` means at least one entry or retained setting failed the existing guard. The script never outputs values or raw validator/exception output.
