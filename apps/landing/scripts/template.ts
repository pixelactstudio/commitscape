/** The HTML template with the page drawn into it: its head and its body where the template marks them. */
export function fillTemplate(template: string, page: { head: string; body: string }): string {
  return template
    .replace("<!--head-->", () => page.head)
    .replace("<!--body-->", () => page.body);
}
