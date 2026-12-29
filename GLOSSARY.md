# Inventory

Inventory management for a small shop: who works in the warehouse and what they are allowed to do.

## Language

**Employee**:
A person who works in the warehouse and logs in to the system under their own username.
_Avoid_: User, account, worker

**Role**:
What an employee is allowed to do. Each employee has exactly one role: admin or storekeeper.
_Avoid_: Permission, group

**Admin**:
An employee who manages other employees.
_Avoid_: Administrator, manager, superuser

**Storekeeper**:
An employee who does warehouse work and does not manage other employees.
_Avoid_: Warehouse worker, clerk, staff

**Deactivated employee**:
An employee who no longer has access but stays on record.
_Avoid_: Deleted employee, blocked employee, disabled employee

**Session**:
A limited period of access that one login gives to an employee on one device. An employee can have several sessions at once.
_Avoid_: Login, token, cookie
