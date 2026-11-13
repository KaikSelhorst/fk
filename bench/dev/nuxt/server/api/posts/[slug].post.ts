export default defineEventHandler(async (event) => ({ liked: getRouterParam(event, "slug"), by: (await readBody<{ by: string }>(event)).by }));
