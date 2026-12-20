/** The items of every product in one list, to find one by its words, its time or its status. */
import { Badge, Btn, Card, Select } from '@kirocrew/app-sdk/ui'
import { type ItemHead, byRank, horizonLabel, horizonOrder, plural } from './data'
import { nameOf, openBlockers, useIndex, useProductNames } from './ItemIndex'
import { FilterBar, Muted, NotRead, NothingFound, Row, Shown, StatusBadge, useItemFilter } from './parts'
import { useKept } from './place'

const PAGE = 100

export function Items() {
  const { read, index } = useIndex()
  const filter = useItemFilter()
  const [pages, setPages] = useKept('pages', 1)
  const { read: named, names } = useProductNames()
  const ids = [...names.keys()].sort((a, b) => (names.get(a) as string).localeCompare(names.get(b) as string))

  return (
    <Shown what="The items" read={read}>
      {(all) => {
        const when = horizonOrder(all.map((item) => item.horizon))
        const found = all.filter(filter.keep).sort((a, b) =>
          when.indexOf(a.horizon) - when.indexOf(b.horizon) ||
          ids.indexOf(a.productId) - ids.indexOf(b.productId) ||
          byRank(a, b))
        const shown = found.slice(0, pages * PAGE)
        return (
          <>
            <FilterBar filter={filter} horizons={when}>
              <div className="flex-1 md:flex-initial">
                <Select
                  options={ids}
                  optionLabels={ids.map((id) => names.get(id) as string)}
                  value={filter.product}
                  clearLabel="All products"
                  onChange={(value) => filter.refine({ in: value })}
                  aria-label="Product"
                />
              </div>
            </FilterBar>
            <NotRead what="The names of the products" read={named} />
            {found.length === 0 ? <NothingFound filter={filter} /> : (
              <>
                <p className="text-[12px] text-muted m-0 mb-3" role="status">{plural(found.length, 'item')}</p>
                {when.filter((horizon) => shown.some((item) => item.horizon === horizon)).map((horizon) => (
                  <section key={horizon} className="mb-5">
                    <h2 className="text-sm font-semibold text-text-strong m-0 mb-2">{horizonLabel(horizon)}</h2>
                    <Card className="p-0 mb-0 overflow-hidden">
                      <ul className="list-none p-0 m-0">
                        {shown.filter((item) => item.horizon === horizon).map((item) => (
                          <FoundItem
                            key={nameOf(item)}
                            item={item}
                            product={names.get(item.productId) ?? item.productId}
                            waits={openBlockers(index, item).length}
                          />
                        ))}
                      </ul>
                    </Card>
                  </section>
                ))}
                {found.length > shown.length && (
                  <div className="flex justify-center">
                    <Btn onClick={() => setPages(pages + 1)}>Show {Math.min(PAGE, found.length - shown.length)} more</Btn>
                  </div>
                )}
              </>
            )}
          </>
        )
      }}
    </Shown>
  )
}

function FoundItem({ item, product, waits }: { item: ItemHead; product: string; waits: number }) {
  return (
    <Row label={`${item.title}, ${product}`} to={{ product: item.productId, item: item.id }}>
      <div className="min-w-0 flex-1">
        <div className="text-[13px] text-text-strong [overflow-wrap:anywhere]">{item.title}</div>
        <div className="text-[12px] text-muted truncate">{item.summary}</div>
        <div className="sm:hidden"><Muted>{product}</Muted></div>
      </div>
      {item.kind === 'epic' && <Badge variant="aim">Epic</Badge>}
      {item.status === 'open' && waits > 0 && <Badge variant="warn">Waits for {waits}</Badge>}
      <StatusBadge status={item.status} />
      <span className="max-sm:hidden shrink-0 max-w-[30%] truncate text-[12px] text-muted">{product}</span>
    </Row>
  )
}
