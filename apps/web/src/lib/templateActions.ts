import { toast } from 'sonner';

import { useUiStore } from '@/store/uiStore';

import { buildCurrentSheetInput, createBoardFromTemplate } from './actions';
import { downloadText, readFileAsText } from './download';
import {
  addUserTemplate,
  buildTemplateFile,
  deleteUserTemplate,
  importUserTemplates,
  type NewTemplateInput,
  parseTemplateFile,
  renameUserTemplate,
  TEMPLATE_FILE_EXTENSION,
  toArchitectureTemplate,
  type UserTemplate,
} from './userTemplates';
import { slugify } from './utils';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.';
}

export async function saveCurrentSheetAsTemplate(
  input: Omit<NewTemplateInput, 'createdBy'>,
): Promise<boolean> {
  try {
    const sheet = await buildCurrentSheetInput();
    if (!sheet) throw new Error('Open a sheet first.');
    const template = addUserTemplate(
      window.localStorage,
      { ...input, createdBy: useUiStore.getState().userName },
      sheet,
      new Date(),
    );
    toast.success(`Saved template “${template.name}”`, {
      description: 'Find it under Library → Templates → My & team templates.',
    });
    return true;
  } catch (error) {
    toast.error('Could not save the template', { description: errorMessage(error) });
    return false;
  }
}

export function createSheetFromUserTemplate(template: UserTemplate): Promise<void> {
  return createBoardFromTemplate(toArchitectureTemplate(template));
}

export function renameTemplate(id: string, name: string): void {
  try {
    renameUserTemplate(window.localStorage, id, name, new Date());
    toast.success('Template renamed');
  } catch (error) {
    toast.error('Could not rename the template', { description: errorMessage(error) });
  }
}

export function deleteTemplate(template: UserTemplate): void {
  try {
    deleteUserTemplate(window.localStorage, template.id);
    toast.success(`Deleted template “${template.name}”`);
  } catch (error) {
    toast.error('Could not delete the template', { description: errorMessage(error) });
  }
}

export function exportTemplates(templates: UserTemplate[]): void {
  if (templates.length === 0) return;
  const fileName =
    templates.length === 1
      ? `${slugify(templates[0].name)}${TEMPLATE_FILE_EXTENSION}`
      : `flowforge-templates-${templates.length}${TEMPLATE_FILE_EXTENSION}`;
  downloadText(
    JSON.stringify(buildTemplateFile(templates, new Date()), null, 2),
    fileName,
    'application/json',
  );
  toast.success(
    templates.length === 1 ? 'Exported template' : `Exported ${templates.length} templates`,
    { description: 'Share the file with your team; they can import it from the template gallery.' },
  );
}

export async function importTemplateFile(file: File): Promise<void> {
  try {
    const templates = parseTemplateFile(await readFileAsText(file));
    const { added, updated } = importUserTemplates(window.localStorage, templates);
    const parts = [added > 0 ? `${added} added` : '', updated > 0 ? `${updated} updated` : ''];
    toast.success('Imported templates', { description: parts.filter(Boolean).join(', ') });
  } catch (error) {
    toast.error('Could not import templates', { description: errorMessage(error) });
  }
}
