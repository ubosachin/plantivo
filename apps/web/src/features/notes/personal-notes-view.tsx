"use client";

import { ApiClientError } from "@plantivo/api-client";
import type { WorkspaceNoteColor, WorkspacePersonalNoteItem } from "@plantivo/contracts";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  FilterBar,
  FormDrawer,
  FormField,
  Input,
  LoadingSkeleton,
  PageHeader,
  SearchInput,
  SelectField,
  SubmitButton,
  SwitchField,
  TextareaInput,
  mapSafeAuthErrorMessage,
} from "@plantivo/ui";
import { createNoteSchema, updateNoteSchema } from "@plantivo/validation";
import { Archive, Edit3, Pin, PinOff, Plus } from "lucide-react";
import { useSearchParams } from "next/navigation";
import * as React from "react";

import { useTenantAuth } from "../../hooks/use-tenant-auth";
import { useNoteMutations, useWorkspaceNotes } from "../../hooks/use-workspace";
import { formatWorkspaceDateTime } from "../../lib/workspace-theme";
import { useWorkspaceUi } from "../../providers/workspace-context";

const NOTE_COLOR_ACCENT: Record<WorkspaceNoteColor, string> = {
  slate: "border-l-slate-400",
  emerald: "border-l-emerald-500",
  amber: "border-l-amber-500",
  sky: "border-l-sky-500",
  rose: "border-l-rose-500",
};

export function PersonalNotesView() {
  const searchParams = useSearchParams();
  const autoOpenNew = searchParams.get("new") === "1";

  const { data: me } = useTenantAuth();
  const { timezone, dateFormat, timeFormat } = useWorkspaceUi();

  const [search, setSearch] = React.useState("");
  const [includeArchived, setIncludeArchived] = React.useState(false);

  const notesQuery = useWorkspaceNotes({
    ...(search.trim() ? { search: search.trim() } : {}),
    includeArchived,
  });
  const { createNote, updateNote, archiveNote } = useNoteMutations();

  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [editingNote, setEditingNote] = React.useState<WorkspacePersonalNoteItem | null>(null);
  const [archiveTarget, setArchiveTarget] = React.useState<WorkspacePersonalNoteItem | null>(null);

  const [title, setTitle] = React.useState("");
  const [content, setContent] = React.useState("");
  const [colorLabel, setColorLabel] = React.useState<WorkspaceNoteColor>("slate");
  const [pinned, setPinned] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [banner, setBanner] = React.useState<string | null>(null);

  const openNewDrawer = React.useCallback(() => {
    setEditingNote(null);
    setTitle("");
    setContent("");
    setColorLabel("slate");
    setPinned(false);
    setFormError(null);
    setDrawerOpen(true);
  }, []);

  const autoOpenedRef = React.useRef(false);
  React.useEffect(() => {
    if (autoOpenNew && !autoOpenedRef.current) {
      autoOpenedRef.current = true;
      openNewDrawer();
    }
  }, [autoOpenNew, openNewDrawer]);

  const openEditDrawer = React.useCallback((note: WorkspacePersonalNoteItem) => {
    setEditingNote(note);
    setTitle(note.title);
    setContent(note.content);
    setColorLabel(note.colorLabel);
    setPinned(note.pinned);
    setFormError(null);
    setDrawerOpen(true);
  }, []);

  async function handleSaveNote(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setBanner(null);

    try {
      if (editingNote) {
        const parsed = updateNoteSchema.safeParse({
          title,
          content,
          colorLabel,
          pinned,
          expectedVersion: editingNote.version,
        });
        if (!parsed.success) {
          setFormError(parsed.error.issues[0]?.message ?? "Invalid note update.");
          return;
        }
        await updateNote.mutateAsync({
          noteId: editingNote.id,
          body: {
            title: parsed.data.title ?? title,
            content: parsed.data.content ?? "",
            colorLabel: parsed.data.colorLabel ?? colorLabel,
            pinned: parsed.data.pinned ?? pinned,
            expectedVersion: editingNote.version,
          },
        });
        setBanner(`Updated note "${title}".`);
      } else {
        const parsed = createNoteSchema.safeParse({
          title,
          content,
          colorLabel,
          pinned,
          ...(me?.activeCompany?.companyId
            ? { expectedCompanyId: me.activeCompany.companyId }
            : {}),
        });
        if (!parsed.success) {
          setFormError(parsed.error.issues[0]?.message ?? "Invalid note fields.");
          return;
        }
        await createNote.mutateAsync({
          title: parsed.data.title,
          content: parsed.data.content,
          colorLabel: parsed.data.colorLabel,
          pinned: parsed.data.pinned,
          ...(parsed.data.expectedCompanyId
            ? { expectedCompanyId: parsed.data.expectedCompanyId }
            : {}),
        });
        setBanner(`Created note "${title}".`);
      }
      setDrawerOpen(false);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 409) {
        setFormError(
          "This note changed in another session (version conflict). Close and reopen to reload.",
        );
        void notesQuery.refetch();
      } else {
        setFormError(mapSafeAuthErrorMessage(err));
      }
    }
  }

  async function handleTogglePin(note: WorkspacePersonalNoteItem) {
    setBanner(null);
    try {
      await updateNote.mutateAsync({
        noteId: note.id,
        body: { pinned: !note.pinned, expectedVersion: note.version },
      });
    } catch (err) {
      setBanner(mapSafeAuthErrorMessage(err));
      void notesQuery.refetch();
    }
  }

  async function handleConfirmArchive() {
    if (!archiveTarget) return;
    try {
      await archiveNote.mutateAsync({
        noteId: archiveTarget.id,
        expectedVersion: archiveTarget.version,
      });
      setBanner(`Archived note "${archiveTarget.title}".`);
      setArchiveTarget(null);
    } catch (err) {
      setFormError(mapSafeAuthErrorMessage(err));
      setArchiveTarget(null);
    }
  }

  const notes = notesQuery.data ?? [];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="My Workspace"
        title="Personal Notes"
        description="Private plain-text memos scoped to your user account and active legal company."
        testId="notes-page-heading"
        actions={
          <Button type="button" size="sm" onClick={openNewDrawer} data-testid="new-note-btn">
            <Plus className="size-3.5" />
            New Note
          </Button>
        }
      />

      {banner ? <Alert variant="success">{banner}</Alert> : null}

      <FilterBar
        hasActiveFilters={includeArchived || search.trim().length > 0}
        onReset={() => {
          setSearch("");
          setIncludeArchived(false);
        }}
        onRefresh={() => void notesQuery.refetch()}
        isRefreshing={notesQuery.isFetching}
      >
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search note title or content..."
          className="w-full sm:w-64"
          testId="notes-search-input"
        />
        <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[var(--plantivo-text-secondary)]">
          <input
            type="checkbox"
            checked={includeArchived}
            onChange={(e) => setIncludeArchived(e.target.checked)}
            className="rounded border-[var(--plantivo-border)] accent-[var(--plantivo-primary)]"
          />
          Show Archived Notes
        </label>
      </FilterBar>

      {notesQuery.isLoading ? <LoadingSkeleton rows={4} variant="cards" /> : null}

      {notesQuery.isError ? (
        <ErrorState
          title="Unable to load personal notes"
          message={mapSafeAuthErrorMessage(notesQuery.error)}
          onRetry={() => void notesQuery.refetch()}
        />
      ) : null}

      {!notesQuery.isLoading && !notesQuery.isError && notes.length === 0 ? (
        <EmptyState
          title="No personal notes yet"
          description="Keep operational checklists, meeting memos, and personal workspace reminders here."
        />
      ) : null}

      {notes.length > 0 ? (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3" data-testid="notes-grid">
          {notes.map((note) => (
            <Card
              key={note.id}
              className={`flex flex-col border-l-4 ${NOTE_COLOR_ACCENT[note.colorLabel] ?? "border-l-slate-400"}`}
              data-testid={`note-card-${note.id}`}
            >
              <CardHeader className="flex-row items-start justify-between gap-2 space-y-0 pb-2">
                <div className="min-w-0">
                  <CardTitle className="truncate text-sm">{note.title}</CardTitle>
                  <p className="mt-0.5 text-[11px] tabular-nums text-[var(--plantivo-text-secondary)]">
                    Updated{" "}
                    {formatWorkspaceDateTime(note.updatedAt, { dateFormat, timeFormat, timezone })}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {note.pinned ? <Badge variant="accent">Pinned</Badge> : null}
                  {note.archivedAt ? <Badge variant="neutral">Archived</Badge> : null}
                </div>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col justify-between gap-3">
                <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-[var(--plantivo-text-primary)]">
                  {note.content || "No note content."}
                </p>
                {!note.archivedAt ? (
                  <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-[var(--plantivo-border)] pt-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => void handleTogglePin(note)}
                    >
                      {note.pinned ? (
                        <>
                          <PinOff className="size-3.5" />
                          Unpin
                        </>
                      ) : (
                        <>
                          <Pin className="size-3.5" />
                          Pin
                        </>
                      )}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => openEditDrawer(note)}
                    >
                      <Edit3 className="size-3.5" />
                      Edit
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setArchiveTarget(note)}
                    >
                      <Archive className="size-3.5" />
                      Archive
                    </Button>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      ) : null}

      <FormDrawer
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        title={editingNote ? "Edit Personal Note" : "New Personal Note"}
        description="Plain-text note stored exclusively for your user in the active company."
      >
        <form onSubmit={(e) => void handleSaveNote(e)} className="space-y-4">
          {formError ? <Alert variant="danger">{formError}</Alert> : null}

          <FormField label="Note Title" htmlFor="note-title" required>
            <Input
              id="note-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Shift handover checklist"
              data-testid="note-title-input"
            />
          </FormField>

          <FormField
            label="Content"
            htmlFor="note-content"
            hint="Plain text only. Executable HTML tags are blocked."
          >
            <TextareaInput
              id="note-content"
              rows={7}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Write personal operational notes..."
              data-testid="note-content-input"
            />
          </FormField>

          <FormField label="Color Label" htmlFor="note-color">
            <SelectField
              id="note-color"
              value={colorLabel}
              onChange={(e) => setColorLabel(e.target.value as WorkspaceNoteColor)}
              options={[
                { value: "slate", label: "Slate" },
                { value: "emerald", label: "Emerald" },
                { value: "amber", label: "Amber" },
                { value: "sky", label: "Sky Blue" },
                { value: "rose", label: "Rose" },
              ]}
            />
          </FormField>

          <SwitchField
            checked={pinned}
            onChange={setPinned}
            label="Pin Note"
            description="Keep this note highlighted in My Workspace and at the top of Notes."
          />

          <div className="flex justify-end gap-2 border-t border-[var(--plantivo-border)] pt-3">
            <Button type="button" variant="secondary" onClick={() => setDrawerOpen(false)}>
              Cancel
            </Button>
            <SubmitButton
              isPending={createNote.isPending || updateNote.isPending}
              pendingLabel="Saving..."
              data-testid="note-save-btn"
            >
              {editingNote ? "Save Changes" : "Save Note"}
            </SubmitButton>
          </div>
        </form>
      </FormDrawer>

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        onOpenChange={(open) => {
          if (!open) setArchiveTarget(null);
        }}
        title="Archive Note"
        description={
          archiveTarget
            ? `Archive "${archiveTarget.title}"? You can still review it by enabling 'Show Archived Notes'.`
            : ""
        }
        confirmLabel="Archive Note"
        isPending={archiveNote.isPending}
        onConfirm={() => void handleConfirmArchive()}
      />
    </div>
  );
}
