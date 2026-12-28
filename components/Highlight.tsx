/** An entry's highlight, with its `**marked**` part in bold. */
export default function Highlight({ text }: { text: string }) {
  return <>{text.split("**").map((t, i) => (i % 2 ? <strong key={i}>{t}</strong> : t))}</>;
}
