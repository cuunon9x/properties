// Asset resolution.
// Images live as files under public/assets/ (never as data URIs in code).
// asset() prefixes import.meta.env.BASE_URL so everything works under the
// GitHub Pages project path /properties/.

export function asset(file: string): string {
  return `${import.meta.env.BASE_URL}assets/${file}`;
}
