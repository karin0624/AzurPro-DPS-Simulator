export function bindDisclosure(
  button: HTMLButtonElement,
  id: string,
  build: () => HTMLElement,
  {
    row,
    initiallyOpen = false,
  }: { row?: HTMLTableRowElement; initiallyOpen?: boolean } = {},
) {
  const trigger = row ?? button;
  let content: HTMLElement | undefined;
  function setOpen(open: boolean) {
    if (open && content) return;
    if (open) {
      content = build();
      content.id = id;
      trigger.after(content);
      button.setAttribute("aria-controls", id);
    } else {
      content?.remove();
      content = undefined;
      button.removeAttribute("aria-controls");
    }
    row?.toggleAttribute("data-expanded", open);
    button.setAttribute("aria-expanded", String(open));
  }
  setOpen(initiallyOpen);
  trigger.addEventListener("click", () => setOpen(!content));
  return setOpen;
}
