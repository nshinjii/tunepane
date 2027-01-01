// YouTube Music's page list keeps a record of every row it has ever shown, and each one holds
// on to its whole old page, so memory climbs with every page visited. This crosses off rows
// that have been gone for a while. The ones on the page are never touched.
type Owner = Element & { inst?: { componentsWithPropertyObservers_?: Record<string, unknown> } };

const EVERY = 10_000;
// Taken before the page loads: YouTube Music replaces these with versions that answer differently.
const rootOf = Node.prototype.getRootNode;
const onPage = (e: Element): boolean => rootOf.call(e, { composed: true }) === document;

export function tidyOldPages(): void {
  let before = new WeakSet<Element>();
  const tidy = () => {
    const gone = new WeakSet<Element>();
    for (const list of document.querySelectorAll<Owner>('ytmusic-section-list-renderer')) {
      for (const rows of Object.values(list.inst?.componentsWithPropertyObservers_ ?? {})) {
        if (!(rows instanceof Map)) continue;
        for (const row of [...rows.keys()] as unknown[]) {
          if (!(row instanceof Element) || onPage(row)) continue;
          // Missing twice in a row, so a page that's only being rebuilt is left alone.
          if (before.has(row)) rows.delete(row);
          else gone.add(row);
        }
      }
    }
    before = gone;
  };
  setInterval(tidy, EVERY);
}
