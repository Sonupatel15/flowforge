import {
  CATEGORY_META,
  HEALTH_RULE_FIELDS,
  HEALTH_RULE_KINDS,
  HEALTH_RULE_SEVERITIES,
  type HealthRule,
  NODE_CATEGORIES,
  type NodeCategory,
} from '@flowforge/shared';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Switch } from '@/components/ui/switch';
import { saveHealthRules } from '@/lib/actions';
import { CUSTOM_TYPE_OPTION_PREFIX } from '@/lib/customTypes';
import { HEALTH_RULE_KIND_META, HEALTH_RULE_PRESETS, normalizeRule } from '@/lib/healthRules';
import { createId } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';

const MULTIPLE = '__multiple';

function scopeValue(rule: HealthRule): string {
  const count = rule.categories.length + rule.customTypes.length;
  if (count === 0) return '';
  if (count > 1) return MULTIPLE;
  if (rule.customTypes.length === 1) return `${CUSTOM_TYPE_OPTION_PREFIX}${rule.customTypes[0]}`;
  return rule.categories[0];
}

/** Lists, edits and saves the sheet's custom health rules. */
export function HealthRulesEditor({ readOnly }: { readOnly: boolean }): React.JSX.Element {
  const savedRules = useGraphStore((state) => state.healthRules);
  const customNodeTypes = useGraphStore((state) => state.customNodeTypes);
  const [draft, setDraft] = useState<HealthRule[]>(savedRules);
  const [saving, setSaving] = useState(false);

  useEffect(() => setDraft(savedRules), [savedRules]);

  const dirty = JSON.stringify(draft) !== JSON.stringify(savedRules);
  const invalid = draft.some((rule) => !rule.name.trim());

  function updateRule(id: string, patch: Partial<HealthRule>): void {
    setDraft((current) => current.map((rule) => (rule.id === id ? { ...rule, ...patch } : rule)));
  }

  function addRule(preset?: HealthRule): void {
    const base =
      preset ?? normalizeRule({ id: '', name: 'New rule', kind: 'min-replicas', value: 2 });
    setDraft((current) => [...current, { ...base, id: createId() }]);
  }

  async function handleSave(): Promise<void> {
    setSaving(true);
    await saveHealthRules(draft.map((rule) => ({ ...rule, name: rule.name.trim() })));
    setSaving(false);
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        Rules are saved with this sheet (and in exported files) and run together with the built-in
        checks. Leave &quot;Applies to&quot; on &quot;All components&quot; to check every node.
      </p>
      <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
        {draft.length === 0 && (
          <p className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
            No custom rules yet. Start from an example below.
          </p>
        )}
        {draft.map((rule) => {
          const meta = HEALTH_RULE_KIND_META[rule.kind];
          return (
            <div key={rule.id} className="space-y-2 rounded-lg border bg-card p-2.5">
              <div className="flex items-center gap-2">
                <Switch
                  checked={rule.enabled}
                  disabled={readOnly}
                  aria-label={`Enable rule ${rule.name}`}
                  onCheckedChange={(enabled) => updateRule(rule.id, { enabled })}
                />
                <Input
                  aria-label="Rule name"
                  value={rule.name}
                  maxLength={120}
                  readOnly={readOnly}
                  className="h-7 flex-1 text-xs"
                  onChange={(event) => updateRule(rule.id, { name: event.target.value })}
                />
                <NativeSelect
                  aria-label="Severity"
                  value={rule.severity}
                  disabled={readOnly}
                  className="h-7 w-24 text-xs"
                  onChange={(event) =>
                    updateRule(rule.id, { severity: event.target.value as HealthRule['severity'] })
                  }
                >
                  {HEALTH_RULE_SEVERITIES.map((severity) => (
                    <option key={severity} value={severity}>
                      {severity}
                    </option>
                  ))}
                </NativeSelect>
                {!readOnly && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Delete rule ${rule.name}`}
                    onClick={() =>
                      setDraft((current) => current.filter((candidate) => candidate.id !== rule.id))
                    }
                  >
                    <Trash2 />
                  </Button>
                )}
              </div>
              <div className="grid grid-cols-3 gap-2">
                <NativeSelect
                  aria-label="Check"
                  value={rule.kind}
                  disabled={readOnly}
                  className="h-7 text-xs"
                  onChange={(event) =>
                    updateRule(rule.id, { kind: event.target.value as HealthRule['kind'] })
                  }
                >
                  {HEALTH_RULE_KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {HEALTH_RULE_KIND_META[kind].label}
                    </option>
                  ))}
                </NativeSelect>
                <NativeSelect
                  aria-label="Applies to"
                  value={scopeValue(rule)}
                  disabled={readOnly}
                  className="h-7 text-xs"
                  onChange={(event) => {
                    const value = event.target.value;
                    if (value === MULTIPLE) return;
                    if (value.startsWith(CUSTOM_TYPE_OPTION_PREFIX)) {
                      updateRule(rule.id, {
                        categories: [],
                        customTypes: [value.slice(CUSTOM_TYPE_OPTION_PREFIX.length)],
                      });
                    } else {
                      updateRule(rule.id, {
                        categories: value ? [value as NodeCategory] : [],
                        customTypes: [],
                      });
                    }
                  }}
                >
                  <option value="">Applies to: all components</option>
                  {scopeValue(rule) === MULTIPLE && (
                    <option value={MULTIPLE}>Several categories / types</option>
                  )}
                  <optgroup label="Categories">
                    {NODE_CATEGORIES.map((category) => (
                      <option key={category} value={category}>
                        {CATEGORY_META[category].label}
                      </option>
                    ))}
                  </optgroup>
                  {customNodeTypes.length > 0 && (
                    <optgroup label="This sheet's custom types">
                      {customNodeTypes.map((type) => (
                        <option key={type.id} value={`${CUSTOM_TYPE_OPTION_PREFIX}${type.id}`}>
                          {type.label}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </NativeSelect>
                {meta.needsValue && (
                  <Input
                    aria-label={meta.valueLabel ?? 'Value'}
                    type="number"
                    min={0}
                    placeholder={meta.valueLabel}
                    value={rule.value ?? ''}
                    readOnly={readOnly}
                    className="h-7 text-xs"
                    onChange={(event) =>
                      updateRule(rule.id, {
                        value:
                          event.target.value === ''
                            ? null
                            : Math.max(0, Number(event.target.value)),
                      })
                    }
                  />
                )}
                {rule.kind === 'required-field' && (
                  <NativeSelect
                    aria-label="Required field"
                    value={rule.field ?? ''}
                    disabled={readOnly}
                    className="h-7 text-xs"
                    onChange={(event) =>
                      updateRule(rule.id, {
                        field: (event.target.value || null) as HealthRule['field'],
                      })
                    }
                  >
                    <option value="">Choose a field…</option>
                    {HEALTH_RULE_FIELDS.map((field) => (
                      <option key={field} value={field}>
                        {field}
                      </option>
                    ))}
                  </NativeSelect>
                )}
                {rule.kind === 'required-tag-prefix' && (
                  <Input
                    aria-label="Tag prefix"
                    placeholder="e.g. owner:"
                    value={rule.text}
                    maxLength={80}
                    readOnly={readOnly}
                    className="h-7 text-xs"
                    onChange={(event) => updateRule(rule.id, { text: event.target.value })}
                  />
                )}
                {rule.kind === 'forbidden-connection' && (
                  <NativeSelect
                    aria-label="Forbidden target category"
                    value={rule.targetCategories[0] ?? ''}
                    disabled={readOnly}
                    className="h-7 text-xs"
                    onChange={(event) =>
                      updateRule(rule.id, {
                        targetCategories: event.target.value
                          ? [event.target.value as NodeCategory]
                          : [],
                      })
                    }
                  >
                    <option value="">Choose a category…</option>
                    {NODE_CATEGORIES.map((category) => (
                      <option key={category} value={category}>
                        {CATEGORY_META[category].label}
                      </option>
                    ))}
                  </NativeSelect>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" className="gap-1.5 text-xs" onClick={() => addRule()}>
            <Plus className="size-3.5" /> New rule
          </Button>
          <NativeSelect
            aria-label="Add an example rule"
            value=""
            className="h-8 w-56 text-xs"
            onChange={(event) => {
              const preset = HEALTH_RULE_PRESETS.find((rule) => rule.id === event.target.value);
              if (preset) addRule(preset);
            }}
          >
            <option value="">Add an example rule…</option>
            {HEALTH_RULE_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.name}
              </option>
            ))}
          </NativeSelect>
          <Button
            size="sm"
            className="ml-auto"
            disabled={!dirty || invalid || saving}
            onClick={() => void handleSave()}
          >
            {saving ? 'Saving…' : 'Save rules'}
          </Button>
        </div>
      )}
    </div>
  );
}
