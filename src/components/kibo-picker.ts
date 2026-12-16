import { actorLabel } from "../simulation/characters/identity.ts";
import {
  type KiboId,
  kiboOptions,
  resolveKiboShiny,
} from "../simulation/kibo.ts";

function requireElement<T extends Element>(root: ParentNode, selector: string) {
  const element = root.querySelector<T>(selector);
  if (!element)
    throw new Error(`キボ選択に必要な要素が見つかりません: ${selector}`);
  return element;
}

function normalizeName(name: string) {
  return name
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[ぁ-ゖ]/gu, (letter) =>
      String.fromCodePoint(letter.charCodeAt(0) + 0x60),
    );
}

export function registerKiboPicker(
  dialog: HTMLDialogElement,
  onSelect: (
    trigger: HTMLButtonElement,
    kiboId: KiboId,
    shinyId: string,
  ) => void,
): (trigger: HTMLButtonElement) => void {
  const content = requireElement<HTMLDivElement>(
    dialog,
    ".kibo-picker-content",
  );
  const search = requireElement<HTMLInputElement>(dialog, ".kibo-search input");
  const filterToggle = requireElement<HTMLButtonElement>(
    dialog,
    ".kibo-filter-toggle",
  );
  const tags = requireElement<HTMLDivElement>(dialog, ".kibo-effect-tags");
  const tagButtons = [...tags.querySelectorAll<HTMLButtonElement>(".kibo-tag")];
  const status = requireElement<HTMLParagraphElement>(
    dialog,
    ".kibo-search-status",
  );
  const footer = requireElement<HTMLElement>(dialog, ".kibo-picker-footer");
  const showAllButton = requireElement<HTMLButtonElement>(
    footer,
    ".kibo-show-all",
  );
  const sections = [
    ...content.querySelectorAll<HTMLElement>("[data-kibo-section]"),
  ].map((section) => {
    const grid = requireElement<HTMLDivElement>(section, ".kibo-grid");
    const cards = [...grid.querySelectorAll<HTMLElement>(".kibo-entry")].map(
      (card) => {
        const button = requireElement<HTMLButtonElement>(card, ".kibo-option");
        const id = button.value as KiboId;
        const option = kiboOptions[id];
        return {
          id,
          card,
          button,
          details: requireElement<HTMLDetailsElement>(card, ".kibo-factors"),
          select: requireElement<HTMLSelectElement>(card, "select"),
          description: requireElement<HTMLParagraphElement>(
            card,
            ".kibo-shiny-effect",
          ),
          confirm: requireElement<HTMLButtonElement>(card, ".kibo-confirm"),
          names: [
            actorLabel(option.kibo.actor),
            ...option.aliases,
            option.number,
          ].map(normalizeName),
          battleEffects: option.battleEffects,
        };
      },
    );
    return { code: section.dataset.kiboSection, section, grid, cards };
  });
  const cards = sections
    .flatMap((section) => section.cards)
    .sort(
      (first, second) =>
        Number(first.card.dataset.catalogPosition) -
        Number(second.card.dataset.catalogPosition),
    );
  const activeTags = new Set<string>();
  let showAll = false;
  let trigger: HTMLButtonElement;

  function setFiltersExpanded(expanded: boolean) {
    filterToggle.ariaExpanded = String(expanded);
    tags.dataset.expanded = String(expanded);
  }

  function render() {
    const query = normalizeName(search.value.trim());
    const filtering = query.length > 0 || activeTags.size > 0;
    const needsCatalog = showAll || filtering;
    const selectedTags = [...activeTags];
    const matches = needsCatalog
      ? cards.filter(
          ({ names, battleEffects }) =>
            (!query || names.some((name) => name.includes(query))) &&
            selectedTags.every((tag) => battleEffects.includes(tag)),
        )
      : [];
    const equipped = sections
      .find(({ code }) => code === "all")
      ?.cards.find(({ id }) => id === trigger.value);

    for (const { code, section, grid, cards: initialCards } of sections) {
      let visible = needsCatalog ? [] : initialCards;
      if (code === "all") visible = matches;
      if (code === "equipped" && !needsCatalog && equipped)
        visible = [equipped];
      grid.replaceChildren(...visible.map(({ card }) => card));
      section.hidden = visible.length === 0;
    }

    status.textContent = needsCatalog
      ? matches.length > 0
        ? `${matches.length}件`
        : "条件に合うキボが見つかりません"
      : "";
    footer.hidden = filtering;
    showAllButton.textContent = showAll
      ? "代表キボに戻る"
      : "すべてのキボを見る";
  }

  filterToggle.addEventListener("click", () => {
    setFiltersExpanded(filterToggle.ariaExpanded !== "true");
    content.scrollTop = 0;
  });
  search.addEventListener("input", () => {
    render();
    content.scrollTop = 0;
  });
  showAllButton.addEventListener("click", () => {
    showAll = !showAll;
    render();
    content.scrollTop = 0;
  });
  for (const button of tagButtons) {
    button.addEventListener("click", () => {
      if (!activeTags.delete(button.value)) activeTags.add(button.value);
      button.ariaPressed = String(activeTags.has(button.value));
      const filtersClosed = filterToggle.ariaExpanded === "false";
      render();
      if (filtersClosed) filterToggle.focus();
    });
  }

  function selectKibo(id: KiboId, shinyId: string) {
    dialog.close();
    onSelect(trigger, id, shinyId);
  }

  function showFactor(card: (typeof cards)[number], shinyId?: string) {
    const factor = resolveKiboShiny(card.id, shinyId);
    card.select.value = factor.id;
    card.description.textContent = factor.description;
  }

  for (const card of cards) {
    card.button.addEventListener("click", () => {
      const shinyId =
        card.id === trigger.value ? trigger.dataset.kiboShiny : undefined;
      selectKibo(card.id, resolveKiboShiny(card.id, shinyId).id);
    });
    card.select.addEventListener("change", () =>
      showFactor(card, card.select.value),
    );
    card.confirm.addEventListener("click", () =>
      selectKibo(card.id, card.select.value),
    );
  }

  return (nextTrigger) => {
    trigger = nextTrigger;
    search.value = "";
    activeTags.clear();
    showAll = false;
    setFiltersExpanded(false);
    for (const button of tagButtons) button.ariaPressed = "false";
    for (const card of cards) {
      const equipped = card.id === trigger.value;
      card.button.ariaPressed = String(equipped);
      card.details.open = false;
      showFactor(card, equipped ? trigger.dataset.kiboShiny : undefined);
    }
    render();
    trigger.focus({ preventScroll: true });
    dialog.showModal();
    content.scrollTop = 0;
  };
}
