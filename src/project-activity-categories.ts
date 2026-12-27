export const activityCategories=['stage','planning','warehouse','calculation'] as const;
export type ActivityCategory=(typeof activityCategories)[number];
