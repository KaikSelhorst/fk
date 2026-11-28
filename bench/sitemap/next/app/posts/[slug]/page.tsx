export default async ({ params }: { params: Promise<{ slug: string }> }) => <h1>{(await params).slug}</h1>;
