# Inventory

Inventory management for a small shop: who works in the warehouse, what they are allowed to do, and which products are in stock.

## Language

**Employee**:
A person who works in the warehouse and logs in to the system under their own username.
_Avoid_: User, account, worker

**Role**:
What an employee is allowed to do. Each employee has exactly one role: admin or storekeeper.
_Avoid_: Permission, group

**Admin**:
An employee who manages other employees and products, and corrects stock balances.
_Avoid_: Administrator, manager, superuser

**Storekeeper**:
An employee who does warehouse work and does not manage employees or products.
_Avoid_: Warehouse worker, clerk, staff

**Deactivated employee**:
An employee who no longer has access but stays on record.
_Avoid_: Deleted employee, blocked employee, disabled employee

**Session**:
A limited period of access that one login gives to an employee on one device. An employee can have several sessions at once.
_Avoid_: Login, token, cookie

**Product**:
A kind of goods that the warehouse keeps, identified by its SKU and counted in one unit of measure.
_Avoid_: Item, article, goods

**Movement**:
A permanent record of one change in the quantity of one product, made by one employee.
_Avoid_: Transaction, operation, stock change

**Receipt**:
A movement that records goods coming into the warehouse.
_Avoid_: Delivery, supply, purchase

**Write-off**:
A movement that records goods leaving the warehouse for any reason, such as a sale or damage.
_Avoid_: Issue, shipment, consumption

**Adjustment**:
A movement by which an admin corrects the stock balance up or down, always with a reason.
_Avoid_: Correction, edit, inventory count

**Stock balance**:
The quantity of a product that is in the warehouse now: the sum of all its movements. It is never negative.
_Avoid_: Stock level, inventory, remainder

**Minimum stock**:
An optional limit set by an admin for a product. When the stock balance is lower than the minimum stock, the product is marked as needing reordering.
_Avoid_: Reorder point, threshold, safety stock
