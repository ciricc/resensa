import { useTranslation } from "react-i18next";
import { ShieldAlert } from "lucide-react";
import type { AgentCapabilities } from "../types";
import { labelCls } from "../utils";

interface AgentGroupProps {
  capabilities: AgentCapabilities;
  skills: string[];
  setSkills: (value: string[]) => void;
  mcpServers: string[];
  setMcpServers: (value: string[]) => void;
}

export function AgentGroup({
  capabilities,
  skills,
  setSkills,
  mcpServers,
  setMcpServers,
}: AgentGroupProps) {
  const { t } = useTranslation();

  const toggle = (list: string[], setList: (v: string[]) => void, name: string) => {
    setList(list.includes(name) ? list.filter((v) => v !== name) : [...list, name]);
  };

  return (
    <div className="mt-8 border-t border-border pt-6">
      <h2 className="text-base font-semibold">{t("harness.agentTitle")}</h2>

      <div className="mt-4 flex gap-2.5 rounded-lg border border-border bg-background/40 px-3.5 py-3 text-sm leading-relaxed text-muted-foreground">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
        <span>{t("agent.warning")}</span>
      </div>

      <div className="mt-5">
        <h3 className={labelCls}>{t("agent.skillsTitle")}</h3>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
          {t("agent.skillsHint")}
        </p>
        <div className="mt-3 overflow-hidden rounded-lg border border-border">
          {capabilities.skills.length === 0 ? (
            <p className="px-3.5 py-3 text-sm text-muted-foreground">{t("agent.skillsEmpty")}</p>
          ) : (
            capabilities.skills.map((skill, i) => (
              <label
                key={skill.name}
                className={`flex cursor-pointer items-start gap-3 px-3.5 py-3 transition-colors hover:bg-secondary/40 ${
                  i > 0 ? "border-t border-border" : ""
                }`}
              >
                <input
                  type="checkbox"
                  checked={skills.includes(skill.name)}
                  onChange={() => toggle(skills, setSkills, skill.name)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-zinc-200"
                />
                <span className="min-w-0">
                  <span className="flex flex-wrap items-baseline gap-2">
                    <span className="text-base font-medium text-foreground">{skill.name}</span>
                    {skill.source && (
                      <span className="font-mono text-xs text-muted-foreground">
                        {skill.source}
                      </span>
                    )}
                  </span>
                  <span className="mt-0.5 block text-sm leading-relaxed text-muted-foreground">
                    {skill.description}
                  </span>
                </span>
              </label>
            ))
          )}
        </div>
      </div>

      <div className="mt-6">
        <h3 className={labelCls}>{t("agent.mcpTitle")}</h3>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
          {t("agent.mcpHint")}
        </p>
        <div className="mt-3 overflow-hidden rounded-lg border border-border">
          {capabilities.mcpServers.length === 0 ? (
            <p className="px-3.5 py-3 text-sm text-muted-foreground">{t("agent.mcpEmpty")}</p>
          ) : (
            capabilities.mcpServers.map((srv, i) => (
              <label
                key={srv.name}
                className={`flex cursor-pointer items-start gap-3 px-3.5 py-3 transition-colors hover:bg-secondary/40 ${
                  i > 0 ? "border-t border-border" : ""
                }`}
              >
                <input
                  type="checkbox"
                  checked={mcpServers.includes(srv.name)}
                  onChange={() => toggle(mcpServers, setMcpServers, srv.name)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-zinc-200"
                />
                <span className="min-w-0">
                  <span className="text-base font-medium text-foreground">{srv.name}</span>
                  <span className="mt-0.5 block truncate font-mono text-xs text-muted-foreground">
                    {srv.url}
                  </span>
                  {srv.description && (
                    <span className="mt-0.5 block text-sm leading-relaxed text-muted-foreground">
                      {srv.description}
                    </span>
                  )}
                </span>
              </label>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
