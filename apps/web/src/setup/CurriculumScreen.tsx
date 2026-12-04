"use client";

import { useCallback, useState, type FormEvent, type ReactNode } from "react";

import { useConfig } from "@/config/ConfigProvider";
import { t, type MessageKey } from "@/i18n/messages";
import { EmptyLine, Panel, ReadHeader, ReadOnlyNote, ReadTable, StatusWord, readStyles } from "@/read/ReadView";
import { Facts, PanelSection, SidePanel } from "@/read/SidePanel";
import { useSession } from "@/session/SessionProvider";
import { AddDialog, Button, Checkbox, Field, Notice, Select } from "@/ui";

import { addOffering, copyOfferings, createGroup, deleteGroup, deleteOffering, loadCurriculum, loadProgrammes, loadSubjects, loadYears, setGroupActive, setOfferingActive, setOfferingGroup, setOfferingPaper, type Loaded } from "./client";
import {
  REASON_MESSAGE,
  canManageStructure,
  formatHundredths,
  paperLine,
  passLine,
  parseHundredths,
  subjectChoices,
  termWords,
  type Curriculum,
  type FailReason,
  type Group,
  type Offering,
  type Subject,
} from "./model";
import { CurriculumTable, ReadSetupHeader, midSentence } from "./ReadSetup";
import { DeleteControl } from "./ProgrammesScreen";
import { StructurePicker } from "./StructurePicker";
import { choiceOf, levelsOf, openTermLevelIds, settle, type KeepLevel, type StructureChoice } from "./structure-picker";
import { Gate, useLoad } from "./useLoad";
import styles from "./setup.module.css";

type Flash = { tone: "ok" | "bad"; text: string };
const groupOptions = (groups: readonly Group[], keep: string | null) => [
  { value: "", label: t("setup.curriculum.noGroup") },
  ...groups.filter((g) => g.active || g.id === keep).map((g) => ({ value: g.id, label: g.name })),
];

// --- The forms ---------------------------------------------------------------------------------------

export function GroupForm({ levelId, onAdded, showTitle = true }: { levelId: string; onAdded: () => void; showTitle?: boolean }) {
  const { api } = useSession();
  const [name, setName] = useState("");
  const [pick, setPick] = useState("1");
  const [errors, setErrors] = useState<{ name?: MessageKey; pick?: MessageKey }>({});
  const [problem, setProblem] = useState<MessageKey | null>(null);
  const [saving, setSaving] = useState(false);
  const say = (key: MessageKey | undefined) => (key ? t(key) : undefined);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setProblem(null);
    const pickCount = /^\d{1,2}$/.test(pick.trim()) ? Number(pick.trim()) : NaN;
    const found: typeof errors = {};
    if (!name.trim()) found.name = "setup.error.nameRequired";
    if (!(pickCount >= 1 && pickCount <= 10)) found.pick = "setup.error.pickInvalid";
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setSaving(true);
    const result = await createGroup(api, levelId, { name: name.trim(), pickCount });
    setSaving(false);
    if (result.ok) {
      setName("");
      setPick("1");
      onAdded();
    } else {
      setProblem(REASON_MESSAGE[result.reason]);
    }
  }

  return (
    <form onSubmit={submit} noValidate className={styles.form}>
      {showTitle ? <h3 className={styles.formTitle}>{t("setup.curriculum.addGroup")}</h3> : null}
      {problem ? <Notice tone="bad">{t(problem)}</Notice> : null}
      <Field
        label={t("setup.curriculum.groupName")}
        hint={t("setup.curriculum.groupNameHint")}
        value={name}
        maxLength={60}
        autoComplete="off"
        onChange={(event) => {
          setName(event.target.value);
          setErrors((e) => ({ ...e, name: undefined }));
        }}
        error={say(errors.name)}
      />
      <Field
        label={t("setup.curriculum.pickCount")}
        inputMode="numeric"
        maxLength={2}
        autoComplete="off"
        value={pick}
        onChange={(event) => {
          setPick(event.target.value);
          setErrors((e) => ({ ...e, pick: undefined }));
        }}
        error={say(errors.pick)}
      />
      <Button type="submit" loading={saving} loadingLabel={t("setup.working")}>
        {t("setup.curriculum.addGroup")}
      </Button>
    </form>
  );
}

/**
 * A subject's paper (D-117): what it is out of, and "This subject has a practical" with the practical's share (75/25 is
 * 25). The practical's marks are entered only in a terminal that holds one. Shared by the Add form and the panel.
 */
export interface PaperValues {
  full: string;
  hasPractical: boolean;
  practical: string;
  /** The pass marks, in marks of the paper; blank: no minimum. Only a school that sets pass marks per subject shows them. */
  passTheory: string;
  passPractical: string;
}
export const paperValues = (o?: { fullMarksHundredths: number; practicalHundredths: number | null; passTheoryHundredths?: number | null; passPracticalHundredths?: number | null }): PaperValues => ({
  full: o ? formatHundredths(o.fullMarksHundredths) : "100",
  hasPractical: (o?.practicalHundredths ?? null) !== null,
  practical: o?.practicalHundredths != null ? formatHundredths(o.practicalHundredths) : "",
  passTheory: o?.passTheoryHundredths != null ? formatHundredths(o.passTheoryHundredths) : "",
  passPractical: o?.passPracticalHundredths != null ? formatHundredths(o.passPracticalHundredths) : "",
});

type PaperErrors = { full?: MessageKey; practical?: MessageKey; passTheory?: MessageKey; passPractical?: MessageKey };

/**
 * The paper as whole hundredths, or which box is wrong. With `perSubject` (the school sets pass marks on each subject) the
 * pass marks are read too: a blank box is no minimum, and each must fit inside its part of the paper. Without it they are
 * left out, so a school that does not use them never sends them.
 */
export const withoutTypedPassMarks = (v: PaperValues, fromScale: boolean): PaperValues => (fromScale ? { ...v, passTheory: "", passPractical: "" } : v);

export function readPaper(
  v: PaperValues,
  perSubject = false,
): { ok: true; fullMarksHundredths: number; practicalHundredths: number | null; passTheoryHundredths?: number | null; passPracticalHundredths?: number | null } | { ok: false; errors: PaperErrors } {
  const full = parseHundredths(v.full);
  const practical = v.hasPractical ? parseHundredths(v.practical) : null;
  const errors: PaperErrors = {};
  if (full === null || full < 100 || full > 100000) errors.full = "setup.error.fullMarksInvalid";
  if (v.hasPractical && (practical === null || practical < 100 || (full !== null && practical >= full))) errors.practical = "setup.error.practicalInvalid";
  let passTheory: number | null = null;
  let passPractical: number | null = null;
  if (perSubject) {
    if (v.passTheory.trim()) {
      passTheory = parseHundredths(v.passTheory);
      const theoryMarks = full === null ? null : full - (practical ?? 0);
      if (passTheory === null || (theoryMarks !== null && passTheory > theoryMarks)) errors.passTheory = "setup.error.passTheoryInvalid";
    }
    if (v.hasPractical && v.passPractical.trim()) {
      passPractical = parseHundredths(v.passPractical);
      if (passPractical === null || (practical !== null && passPractical > practical)) errors.passPractical = "setup.error.passPracticalInvalid";
    }
  }
  if (errors.full || errors.practical || errors.passTheory || errors.passPractical) return { ok: false, errors };
  return { ok: true, fullMarksHundredths: full!, practicalHundredths: practical, ...(perSubject ? { passTheoryHundredths: passTheory, passPracticalHundredths: passPractical } : {}) };
}

function PaperFields({ values, errors, onChange, disabled }: { values: PaperValues; errors: PaperErrors; onChange: (next: PaperValues) => void; disabled?: boolean }) {
  const { config } = useConfig();
  const fromScale = config?.school.passFromScale === true;
  const perSubject = config?.school.passMarksPerSubject === true && !fromScale;
  return (
    <>
      <Field
        label={t("setup.curriculum.fullMarks")}
        hint={t("setup.curriculum.fullMarksHint")}
        inputMode="decimal"
        autoComplete="off"
        value={values.full}
        disabled={disabled}
        onChange={(event) => onChange({ ...values, full: event.target.value })}
        error={errors.full ? t(errors.full) : undefined}
      />
      <Checkbox
        label={t("setup.curriculum.hasPractical")}
        hint={t("setup.curriculum.hasPracticalHint")}
        checked={values.hasPractical}
        disabled={disabled}
        onChange={(event) => onChange({ ...values, hasPractical: event.target.checked })}
      />
      {values.hasPractical ? (
        <Field
          label={t("setup.curriculum.practicalMarks")}
          hint={t("setup.curriculum.practicalMarksHint")}
          inputMode="decimal"
          autoComplete="off"
          value={values.practical}
          disabled={disabled}
          onChange={(event) => onChange({ ...values, practical: event.target.value })}
          error={errors.practical ? t(errors.practical) : undefined}
        />
      ) : null}
      {fromScale ? <p className={readStyles.rowMeta}>{t("setup.curriculum.passFromScale")}</p> : null}
      {perSubject ? (
        <>
          <Field
            label={t("setup.curriculum.passTheory")}
            hint={t("setup.curriculum.passTheoryHint")}
            inputMode="decimal"
            autoComplete="off"
            value={values.passTheory}
            disabled={disabled}
            onChange={(event) => onChange({ ...values, passTheory: event.target.value })}
            error={errors.passTheory ? t(errors.passTheory) : undefined}
          />
          {values.hasPractical ? (
            <Field
              label={t("setup.curriculum.passPractical")}
              hint={t("setup.curriculum.passPracticalHint")}
              inputMode="decimal"
              autoComplete="off"
              value={values.passPractical}
              disabled={disabled}
              onChange={(event) => onChange({ ...values, passPractical: event.target.value })}
              error={errors.passPractical ? t(errors.passPractical) : undefined}
            />
          ) : null}
        </>
      ) : null}
    </>
  );
}

export function OfferingForm({
  levelId,
  sectionKey,
  subjects,
  offerings,
  groups,
  onAdded,
  showTitle = true,
}: {
  levelId: string;
  /** The level's wing: only its subjects may join (D-114). */
  sectionKey: string;
  subjects: readonly Subject[];
  offerings: readonly Offering[];
  groups: readonly Group[];
  onAdded: () => void;
  /** Off inside the Add pop-up, which carries the title itself. */
  showTitle?: boolean;
}) {
  const { api } = useSession();
  const { term } = useConfig();
  const words = termWords(term);
  const choices = subjectChoices(subjects, offerings, sectionKey);
  const [subjectId, setSubjectId] = useState("");
  const [credit, setCredit] = useState("");
  const [groupId, setGroupId] = useState("");
  const [paper, setPaper] = useState<PaperValues>(paperValues());
  const [errors, setErrors] = useState<PaperErrors & { subject?: MessageKey; credit?: MessageKey }>({});
  const [problem, setProblem] = useState<MessageKey | null>(null);
  const [saving, setSaving] = useState(false);
  const school = useConfig().config?.school;
  const perSubject = school?.passMarksPerSubject === true;
  const fromScale = school?.passFromScale === true;

  if (choices.length === 0) return <p className={styles.muted}>{t("setup.curriculum.noSubjectsLeft", words)}</p>;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setProblem(null);
    const hundredths = credit.trim() ? parseHundredths(credit) : null;
    const found: typeof errors = {};
    if (!subjectId) found.subject = "setup.error.subjectRequired";
    if (credit.trim() && (hundredths === null || hundredths < 1 || hundredths > 10000)) found.credit = "setup.error.creditInvalid";
    const read = readPaper(withoutTypedPassMarks(paper, fromScale), perSubject);
    if (!read.ok) Object.assign(found, read.errors);
    setErrors(found);
    if (Object.keys(found).length > 0 || !read.ok) return;

    setSaving(true);
    const result = await addOffering(api, { levelId, subjectId, creditHundredths: hundredths, groupId: groupId || null, fullMarksHundredths: read.fullMarksHundredths, practicalHundredths: read.practicalHundredths, passTheoryHundredths: read.passTheoryHundredths, passPracticalHundredths: read.passPracticalHundredths });
    setSaving(false);
    if (result.ok) {
      setSubjectId("");
      setCredit("");
      setGroupId("");
      setPaper(paperValues());
      onAdded();
    } else {
      setProblem(REASON_MESSAGE[result.reason]);
    }
  }

  return (
    <form onSubmit={submit} noValidate className={styles.form}>
      {showTitle ? <h3 className={styles.formTitle}>{t("setup.curriculum.addSubject", words)}</h3> : null}
      {problem ? <Notice tone="bad">{t(problem)}</Notice> : null}
      <Select
        label={t("setup.curriculum.subject")}
        value={subjectId}
        onChange={(event) => {
          setSubjectId(event.target.value);
          setErrors((e) => ({ ...e, subject: undefined }));
        }}
        options={[{ value: "", label: t("setup.programmes.choose") }, ...choices]}
        error={errors.subject ? t(errors.subject) : undefined}
      />
      <Field
        label={t("setup.curriculum.credit")}
        hint={t("setup.curriculum.creditHint")}
        inputMode="decimal"
        autoComplete="off"
        value={credit}
        onChange={(event) => {
          setCredit(event.target.value);
          setErrors((e) => ({ ...e, credit: undefined }));
        }}
        error={errors.credit ? t(errors.credit) : undefined}
      />
      <PaperFields
        values={paper}
        errors={errors}
        onChange={(next) => {
          setPaper(next);
          setErrors((e) => ({ ...e, full: undefined, practical: undefined, passTheory: undefined, passPractical: undefined }));
        }}
      />
      {groups.some((g) => g.active) ? <Select label={t("setup.curriculum.group")} value={groupId} onChange={(event) => setGroupId(event.target.value)} options={groupOptions(groups, null)} /> : null}
      <Button type="submit" loading={saving} loadingLabel={t("setup.working")}>
        {t("setup.curriculum.addSubject", words)}
      </Button>
    </form>
  );
}

/** A subject's paper, changed from its panel. A change applies to mark sheets made from now on (each sheet keeps its own). */
export function PaperForm({ offering, onSaved }: { offering: Offering; onSaved: () => void }) {
  const { api } = useSession();
  const [values, setValues] = useState<PaperValues>(paperValues(offering));
  const [errors, setErrors] = useState<PaperErrors>({});
  const [problem, setProblem] = useState<MessageKey | null>(null);
  const [saving, setSaving] = useState(false);
  const school = useConfig().config?.school;
  const perSubject = school?.passMarksPerSubject === true;
  const fromScale = school?.passFromScale === true;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setProblem(null);
    const read = readPaper(withoutTypedPassMarks(values, fromScale), perSubject);
    if (!read.ok) {
      setErrors(read.errors);
      return;
    }
    setSaving(true);
    const result = await setOfferingPaper(api, offering.id, {
      fullMarksHundredths: read.fullMarksHundredths,
      practicalHundredths: read.practicalHundredths,
      passTheoryHundredths: read.passTheoryHundredths,
      passPracticalHundredths: read.passPracticalHundredths,
    });
    setSaving(false);
    if (result.ok) onSaved();
    else setProblem(REASON_MESSAGE[result.reason]);
  }

  return (
    <form onSubmit={submit} noValidate className={styles.form} aria-label={t("setup.curriculum.paperOf", { name: offering.subject.name })}>
      {problem ? <Notice tone="bad">{t(problem)}</Notice> : null}
      <PaperFields
        values={values}
        errors={errors}
        onChange={(next) => {
          setValues(next);
          setErrors({});
        }}
      />
      <p className={readStyles.rowMeta}>{t("setup.curriculum.paperNote")}</p>
      <Button type="submit" variant="secondary" loading={saving} loadingLabel={t("setup.working")}>
        {t("setup.curriculum.savePaper")}
      </Button>
    </form>
  );
}

// --- The view ----------------------------------------------------------------------------------------

export interface CurriculumViewProps {
  curriculum: Curriculum;
  canManage: boolean;
  busy: string | null;
  onToggleGroup: (group: Group) => void;
  onToggleOffering: (offering: Offering) => void;
  onSetGroup: (offering: Offering, groupId: string | null) => void;
  /** Delete what was made by mistake, while nothing uses it; true when it is gone. */
  onDeleteOffering?: (offering: Offering) => Promise<boolean>;
  onDeleteGroup?: (group: Group) => Promise<boolean>;
  /** Called after a group is added or a paper saved, so the screen can reload. */
  onChanged?: () => void;
  /** What the last change said, shown where the person is working (the open subject's panel, or the page). */
  notice?: ReactNode;
}

/** The marks a subject is out of, in one line. */
const marksSummary = (o: Offering) => paperLine(o);

/** Switch off or on, named for what it switches. */
function SwitchButton({ id, busy, active, name, label, labelOn, onClick, variant = "quiet" }: { id: string; busy: string | null; active: boolean; name: string; label: MessageKey; labelOn: MessageKey; onClick: () => void; variant?: "quiet" | "secondary" }) {
  return (
    <Button variant={variant} loading={busy === id} loadingLabel={t("setup.working")} disabled={busy !== null && busy !== id} aria-label={t(active ? label : labelOn, { name })} onClick={onClick}>
      {t(active ? "setup.programmes.switchOff" : "setup.programmes.switchOn")}
    </Button>
  );
}

/** One subject of the level, opened from its row: its facts, its elective group, its paper, and Switch off. */
export function SubjectPanel({
  curriculum,
  offering,
  busy,
  notice,
  onClose,
  onToggleOffering,
  onSetGroup,
  onDeleteOffering,
  onChanged,
}: Omit<CurriculumViewProps, "canManage" | "onToggleGroup" | "onChanged" | "onDeleteGroup"> & { offering: Offering; onClose: () => void; onChanged: () => void }) {
  const { moduleEnabled, config } = useConfig();
  return (
    <SidePanel
      title={offering.subject.name}
      subtitle={`${curriculum.level.programmeName} · ${curriculum.level.name}`}
      status={offering.active ? <StatusWord tone="ok">{t("setup.read.inUse")}</StatusWord> : <StatusWord>{t("setup.curriculum.subjectOff")}</StatusWord>}
      busy={busy !== null}
      onClose={onClose}
      foot={
        <SwitchButton
          id={offering.id}
          busy={busy}
          active={offering.active}
          name={offering.subject.name}
          label="setup.curriculum.subjectSwitchOffItem"
          labelOn="setup.curriculum.subjectSwitchOnItem"
          variant={offering.active ? "quiet" : "secondary"}
          onClick={() => onToggleOffering(offering)}
        />
      }
    >
      {notice}
      <Facts
        rows={[
          { name: t("setup.read.code"), value: offering.subject.code ?? "—" },
          { name: t("setup.read.credit"), value: offering.creditHundredths === null ? "—" : formatHundredths(offering.creditHundredths) },
        ]}
      />
      {moduleEnabled("electives") ? (
        <Select
          label={t("setup.curriculum.groupOf", { name: offering.subject.name })}
          value={offering.group?.id ?? ""}
          disabled={busy !== null}
          onChange={(event) => onSetGroup(offering, event.target.value || null)}
          options={groupOptions(curriculum.groups, offering.group?.id ?? null)}
        />
      ) : null}
      <PanelSection title={t("setup.curriculum.paper")}>
        <p className={readStyles.rowMeta}>{[paperLine(offering), config?.school.passMarksPerSubject && !config.school.passFromScale ? passLine(offering) : null].filter(Boolean).join(" · ")}</p>
        <PaperForm key={`${offering.id}-${offering.fullMarksHundredths}-${offering.practicalHundredths}-${offering.passTheoryHundredths}-${offering.passPracticalHundredths}`} offering={offering} onSaved={onChanged} />
      </PanelSection>
      {onDeleteOffering ? <DeleteControl name={offering.subject.name} canDelete={offering.canDelete} blocked="setup.curriculum.offeringInUse" onDelete={() => onDeleteOffering(offering)} /> : null}
    </SidePanel>
  );
}

/**
 * One level's curriculum (redesigned in D-106 after the Principal's read table): the subjects in a table, each opening a
 * side panel for its elective group and its paper; the elective groups below. Switching off keeps the history;
 * nothing is deleted. Someone who may not change it reads the Principal's table.
 */
export function CurriculumView({ curriculum, canManage, busy, onToggleGroup, onToggleOffering, onSetGroup, onDeleteOffering, onDeleteGroup, onChanged = () => {}, notice }: CurriculumViewProps) {
  const { term, moduleEnabled } = useConfig();
  // A school with no elective subjects (D-142) has no groups to make or to read.
  const electivesOn = moduleEnabled("electives");
  const words = termWords(term);
  const [open, setOpen] = useState<string | null>(null);
  const { groups, offerings } = curriculum;
  if (!canManage) return <CurriculumTable curriculum={curriculum} />;
  const opened = offerings.find((o) => o.id === open) ?? null;

  return (
    <>
      <Panel title={t("setup.curriculum.subjects")} labelledBy="curriculum-subjects">
        {offerings.length === 0 ? (
          <EmptyLine>{t("setup.curriculum.subjectsEmpty", words)}</EmptyLine>
        ) : (
          <ReadTable
            caption={t("setup.curriculum.subjects")}
            rows={offerings}
            rowKey={(o) => o.id}
            columns={[
              { key: "subject", label: t("setup.read.subject"), primary: true, cell: (o) => (o.subject.code ? t("setup.curriculum.subjectCode", { name: o.subject.name, code: o.subject.code }) : o.subject.name) },
              { key: "credit", label: t("setup.read.credit"), align: "end", cell: (o) => (o.creditHundredths === null ? "—" : formatHundredths(o.creditHundredths)) },
              { key: "marks", label: t("setup.curriculum.marks"), cell: marksSummary },
              ...(electivesOn ? [{ key: "group", label: t("setup.read.elective"), cell: (o: Offering) => o.group?.name ?? t("setup.read.compulsory") }] : []),
              { key: "status", label: t("attendance.class.status"), cell: (o) => (o.active ? <StatusWord tone="ok">{t("setup.read.inUse")}</StatusWord> : <StatusWord>{t("setup.curriculum.subjectOff")}</StatusWord>) },
              {
                key: "edit",
                label: t("setup.read.actions"),
                align: "end",
                plain: true,
                cell: (o) => (
                  <Button variant="secondary" aria-label={t("setup.curriculum.editItem", { name: o.subject.name })} onClick={() => setOpen(o.id)}>
                    {t("setup.curriculum.edit")}
                  </Button>
                ),
              },
            ]}
          />
        )}
      </Panel>

      {electivesOn ? (
        <Panel
          title={t("setup.curriculum.groups")}
          labelledBy="curriculum-groups"
          actions={
            <AddDialog label={t("setup.curriculum.addGroup")} title={t("setup.curriculum.addGroup")} variant="secondary">
              {(close) => (
                <GroupForm
                  levelId={curriculum.level.id}
                  showTitle={false}
                  onAdded={() => {
                    close();
                    onChanged();
                  }}
                />
              )}
            </AddDialog>
          }
        >
          <p className={readStyles.rowMeta}>{t("setup.curriculum.groupsHint")}</p>
          {groups.length === 0 ? (
            <EmptyLine>{t("setup.curriculum.groupsEmpty")}</EmptyLine>
          ) : (
            <ul className={readStyles.rows}>
              {groups.map((group) => {
                const names = offerings.filter((o) => o.group?.id === group.id).map((o) => o.subject.name);
                return (
                  <li key={group.id} className={readStyles.rowItem}>
                    <div className={readStyles.rowHead}>
                      <h3 className={readStyles.rowTitle}>{group.name}</h3>
                      <span className={readStyles.cellWords}>
                        {group.active ? null : <StatusWord>{t("setup.curriculum.groupOff")}</StatusWord>}
                        <SwitchButton
                          id={group.id}
                          busy={busy}
                          active={group.active}
                          name={group.name}
                          label="setup.curriculum.groupSwitchOffItem"
                          labelOn="setup.curriculum.groupSwitchOnItem"
                          onClick={() => onToggleGroup(group)}
                        />
                      </span>
                    </div>
                    <p className={readStyles.rowMeta}>{names.length > 0 ? t("setup.read.choose", { n: group.pickCount, names: names.join(", ") }) : t("setup.curriculum.groupPicks", { n: group.pickCount })}</p>
                    {onDeleteGroup ? <DeleteControl name={group.name} canDelete={group.canDelete} blocked="setup.curriculum.groupInUse" onDelete={() => onDeleteGroup(group)} /> : null}
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      ) : null}

      {opened ? (
        <SubjectPanel
          curriculum={curriculum}
          offering={opened}
          busy={busy}
          notice={notice}
          onClose={() => setOpen(null)}
          onToggleOffering={onToggleOffering}
          onSetGroup={onSetGroup}
          onDeleteOffering={onDeleteOffering}
          onChanged={onChanged}
        />
      ) : null}
    </>
  );
}

/** Copy the subjects of another level of the same programme into this one (R-001). Says how many came over. */
export function CopyForm({ levelId, from, onCopied }: { levelId: string; from: readonly { id: string; name: string }[]; onCopied: (copied: number) => void }) {
  const { api } = useSession();
  const { term } = useConfig();
  const words = termWords(term);
  const [sourceId, setSourceId] = useState("");
  const [problem, setProblem] = useState<MessageKey | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setProblem(null);
    if (!sourceId) {
      setProblem("setup.error.copyFromRequired");
      return;
    }
    setSaving(true);
    const result = await copyOfferings(api, sourceId, levelId);
    setSaving(false);
    if (result.ok) onCopied(result.copied);
    else setProblem(REASON_MESSAGE[result.reason]);
  }

  return (
    <form onSubmit={submit} noValidate className={styles.form}>
      {problem ? <Notice tone="bad">{t(problem, words)}</Notice> : null}
      <Select
        label={t("setup.curriculum.copyFrom")}
        hint={t("setup.curriculum.copyHint", words)}
        value={sourceId}
        onChange={(event) => setSourceId(event.target.value)}
        options={[{ value: "", label: t("setup.programmes.choose") }, ...from.map((l) => ({ value: l.id, label: l.name }))]}
      />
      <Button type="submit" loading={saving} loadingLabel={t("setup.working")}>
        {t("setup.curriculum.copyButton")}
      </Button>
    </form>
  );
}

// --- The screen --------------------------------------------------------------------------------------

export function CurriculumScreen() {
  const { api, me } = useSession();
  const { term } = useConfig();
  const words = termWords(term);
  const canManage = canManageStructure(me?.roles ?? []);
  const loadProgrammesNow = useCallback(() => loadProgrammes(api), [api]);
  const loadSubjectsNow = useCallback(() => loadSubjects(api), [api]);
  const programmes = useLoad(loadProgrammesNow);
  const subjects = useLoad(loadSubjectsNow);
  const loadTermsNow = useCallback(() => loadYears(api), [api]);
  const terms = useLoad(loadTermsNow);
  const [picked, setPicked] = useState<StructureChoice | null>(null);
  const [showAll, setShowAll] = useState(false);
  // By default only the levels an open term runs (D-114): the ones the school works with now. All on request.
  const open = terms.view.status === "ready" ? openTermLevelIds(terms.view.data.years) : new Set<string>();
  const keep: KeepLevel = (level) => showAll || open.has(level.id);
  const all = programmes.view.status === "ready" ? programmes.view.data.programmes : [];
  // An empty "Choose…" is a dead end, so the first level offered opens for everyone (D-104, and for the Co-ordinator D-106).
  const firstLevel = all.flatMap((p) => levelsOf(p, keep))[0]?.id ?? null;
  const choice = settle(all, picked ?? choiceOf(all, firstLevel), keep);
  const levelId = choice.levelId ?? "";
  const loadCurriculumNow = useCallback(
    (): Promise<Loaded<Curriculum | null>> => (levelId ? loadCurriculum(api, levelId) : Promise.resolve({ ok: true, data: null })),
    [api, levelId],
  );
  const curriculum = useLoad(loadCurriculumNow);
  const [flash, setFlash] = useState<Flash | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function run(id: string, action: () => Promise<{ ok: true } | { ok: false; reason: FailReason }>, done: MessageKey) {
    if (busy) return;
    setBusy(id);
    setFlash(null);
    const result = await action();
    setBusy(null);
    setFlash(result.ok ? { tone: "ok", text: t(done) } : { tone: "bad", text: t(REASON_MESSAGE[result.reason]) });
    await curriculum.reload();
  }
  async function remove(action: () => Promise<{ ok: true } | { ok: false; reason: FailReason }>): Promise<boolean> {
    const result = await action();
    setFlash(result.ok ? { tone: "ok", text: t("structure.done.deleted") } : { tone: "bad", text: t(REASON_MESSAGE[result.reason]) });
    await curriculum.reload();
    return result.ok;
  }
  const added = () => {
    setFlash({ tone: "ok", text: t("setup.done.added") });
    void curriculum.reload();
  };
  // The other levels of this level's programme (Department) it can copy its subjects from (R-001).
  const siblings = (all.find((p) => p.levels.some((l) => l.id === levelId))?.levels ?? []).filter((l) => l.active && l.id !== levelId).map((l) => ({ id: l.id, name: l.name }));
  const copied = (n: number) => {
    setFlash({ tone: "ok", text: n === 0 ? t("setup.curriculum.copyNothing", words) : n === 1 ? t("setup.curriculum.copyDoneOne") : t("setup.curriculum.copyDone", { n: String(n) }) });
    void curriculum.reload();
  };
  const onOff = (active: boolean): MessageKey => (active ? "setup.done.switchedOff" : "setup.done.switchedOn");
  const data = curriculum.view.status === "ready" ? curriculum.view.data : null;
  const notice = flash ? <Notice tone={flash.tone}>{flash.text}</Notice> : null;

  return (
    <>
      {canManage ? (
        <ReadHeader
          title={t("setup.curriculum.title")}
          subtitle={t("setup.curriculum.intro", words)}
          actions={
            data && subjects.view.status === "ready" ? (
              <>
                {siblings.length > 0 ? (
                  <AddDialog label={t("setup.curriculum.copy", words)} title={t("setup.curriculum.copy", words)} variant="secondary" plus={false}>
                    {(close) => (
                      <CopyForm
                        levelId={data.level.id}
                        from={siblings}
                        onCopied={(n) => {
                          close();
                          copied(n);
                        }}
                      />
                    )}
                  </AddDialog>
                ) : null}
              <AddDialog label={t("setup.curriculum.addSubject", words)} title={t("setup.curriculum.addSubject", words)}>
                {(close) => (
                  <OfferingForm
                    levelId={data.level.id}
                    sectionKey={data.level.sectionKey}
                    subjects={subjects.view.status === "ready" ? subjects.view.data.subjects : []}
                    offerings={data.offerings}
                    groups={data.groups}
                    showTitle={false}
                    onAdded={() => {
                      close();
                      added();
                    }}
                  />
                )}
              </AddDialog>
              </>
            ) : undefined
          }
        />
      ) : (
        <ReadSetupHeader title={t("setup.curriculum.title")} subtitle={t("setup.read.curriculumSubtitle", midSentence(words))} />
      )}
      {notice}

      <Gate view={programmes.view} onRetry={() => void programmes.reload()}>
        {(data) =>
          data.programmes.every((p) => levelsOf(p).length === 0) ? (
            <EmptyLine>{t("setup.curriculum.noLevels", words)}</EmptyLine>
          ) : (
            <div className={styles.pickerRow}>
              <StructurePicker
                programmes={data.programmes}
                keep={keep}
                value={choice}
                empty={t("setup.curriculum.noOpenLevels")}
                onChange={(next) => {
                  setFlash(null);
                  setPicked(next);
                }}
              />
              <Checkbox label={t("setup.curriculum.showAll")} checked={showAll} onChange={(event) => setShowAll(event.target.checked)} />
            </div>
          )
        }
      </Gate>

      {levelId ? (
        <Gate view={curriculum.view} onRetry={() => void curriculum.reload()}>
          {(level) =>
            level === null ? null : (
              <CurriculumView
                curriculum={level}
                canManage={canManage}
                busy={busy}
                notice={notice}
                onChanged={added}
                onToggleGroup={(g) => void run(g.id, () => setGroupActive(api, g.id, !g.active), onOff(g.active))}
                onToggleOffering={(o) => void run(o.id, () => setOfferingActive(api, o.id, !o.active), onOff(o.active))}
                onSetGroup={(o, groupId) => void run(o.id, () => setOfferingGroup(api, o.id, groupId), "setup.done.changed")}
                onDeleteOffering={(o) => remove(() => deleteOffering(api, o.id))}
                onDeleteGroup={(g) => remove(() => deleteGroup(api, g.id))}
              />
            )
          }
        </Gate>
      ) : null}

      {canManage ? null : <ReadOnlyNote>{t("setup.read.readOnly", { coordinator: term("role.coordinator") })}</ReadOnlyNote>}
    </>
  );
}
