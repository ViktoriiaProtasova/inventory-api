# Derive the stock balance from movements

The stock balance of a product is the sum of its movements and is not stored anywhere else. Movements are never changed or deleted: an adjustment corrects a mistake. This way the balance always matches the history, and the history shows who changed the balance and when.

## Considered options

- **A balance column on the product, updated with each movement**: faster to read, but the same fact is stored twice, and a bug or a manual edit can make the column disagree with the history.

## Consequences

- Reading a balance adds up all movements of the product, so movements have an index on the product. If this becomes too slow, a stored balance can be added and filled from the movements.
- The check that the balance does not become negative and the insert of the movement must happen in one transaction that takes the write lock first. Otherwise, two simultaneous write-offs can both pass the check.
- A product that has movements cannot be deleted, and its unit of measure cannot change. The check for movements and the change or deletion happen in one transaction, for the same reason.
