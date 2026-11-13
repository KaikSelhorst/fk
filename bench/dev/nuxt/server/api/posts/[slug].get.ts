import { getPost } from "../../../app/data";

export default defineEventHandler((event) => getPost(getRouterParam(event, "slug")!));
