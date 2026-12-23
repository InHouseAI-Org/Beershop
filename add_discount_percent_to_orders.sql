-- Add discount_percent column to orders table so order bills store both discount percentage and calculated discount amount
ALTER TABLE orders
ADD COLUMN IF NOT EXISTS discount_percent DECIMAL(7, 2) DEFAULT 0;

COMMENT ON COLUMN orders.discount_percent IS 'Discount percentage applied to order items subtotal; orders.discount stores the calculated rupee discount';
