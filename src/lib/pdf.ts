// Runs in the browser: reads a PDF's title, identifiers and first pages of text.
export async function extractPdf(file: { name: string; arrayBuffer(): Promise<ArrayBuffer> }) {
  const { getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(await file.arrayBuffer()));
  const meta = (await pdf.getMetadata().catch(() => null)) as { info?: { Title?: string } } | null;
  let text = "";
  let title = "";
  for (let n = 1; n <= Math.min(pdf.numPages, 3); n++) {
    const page = await pdf.getPage(n);
    const content = await page.getTextContent();
    const items = content.items.filter((i): i is typeof i & { str: string; transform: number[]; height: number } => "str" in i);
    text += items.map((i) => i.str).join(" ") + "\n";
    if (n === 1) {
      // The title is usually the largest horizontal text on the first page.
      const horizontal = items.filter((i) => i.str.trim() && Math.abs(i.transform[1]) < 0.01);
      const size = (i: { height: number; transform: number[] }) => i.height || Math.abs(i.transform[3]);
      const max = Math.max(0, ...horizontal.map(size));
      title = horizontal
        .filter((i) => size(i) >= max * 0.95)
        .map((i) => i.str)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 300);
    }
  }
  const arxiv = text.match(/arXiv:\s*(\d{4}\.\d{4,5})/i)?.[1];
  const doi = text.match(/\b(10\.\d{4,9}\/[^\s"<>]+)/)?.[1]?.replace(/[.,;)]+$/, "");
  return { title, metaTitle: meta?.info?.Title, arxiv, doi, text: text.slice(0, 6000), filename: file.name };
}
