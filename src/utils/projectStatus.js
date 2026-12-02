const isProjectFlagSet = (value) => {
  if (typeof value === 'boolean') return value;
  return ['1', 'true', 'yes'].includes(String(value ?? '').trim().toLowerCase());
};

export const isActiveProject = (project) => ![
  project?.is_delete,
  project?.is_deleted,
  project?.is_trash,
  project?.is_draft,
].some(isProjectFlagSet);
