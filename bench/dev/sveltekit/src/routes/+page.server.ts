import { listPosts } from "../lib/data";
export const load = async () => ({ posts: await listPosts() });
