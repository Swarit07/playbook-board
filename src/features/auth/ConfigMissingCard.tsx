import type { SupabaseConfigProblem } from "../../lib/supabase";
import { FullPageCard } from "./FullPageCard";

const reasonText: Record<SupabaseConfigProblem["reason"], string> = {
  missing: "is missing",
  invalid: "is not a valid https URL",
  not_publishable: "must be the publishable key (sb_publishable_…). Never use a secret key",
};

export function ConfigMissingCard({ problems }: { problems: SupabaseConfigProblem[] }) {
  return (
    <FullPageCard title="Playbook is not configured">
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {problems.map(({ name, reason }) => (
          <li key={name}>
            <code className="font-mono text-(--text-1)">{name}</code> {reasonText[reason]}.
          </li>
        ))}
      </ul>
      <p className="m-0">
        Copy <code className="font-mono text-(--text-1)">.env.example</code> to{" "}
        <code className="font-mono text-(--text-1)">.env.local</code>, fill in both values from your
        Supabase project (Project Settings, API Keys), then restart the dev server.
      </p>
    </FullPageCard>
  );
}
