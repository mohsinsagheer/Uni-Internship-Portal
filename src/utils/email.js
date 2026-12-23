export const isOfficialUniversityEmail = (email) => {
  if (!email || typeof email !== 'string') return false;
  const lower = email.trim().toLowerCase();
  return (
    lower.endsWith('@comsats.edu.pk')
    || lower.endsWith('@isbstudent.comsats.edu.pk')
    || lower.endsWith('@isbstudents.comsats.edu.pk')
    || lower.endsWith('@isbfaculty.comsats.edu.pk')
  );
};
