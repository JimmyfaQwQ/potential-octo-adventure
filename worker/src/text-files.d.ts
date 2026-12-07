// A file imported with "?raw" arrives as its text. The bundler (Vite) does
// this; the declaration only tells the type checker.
declare module "*.md?raw" {
  const text: string;
  export default text;
}
