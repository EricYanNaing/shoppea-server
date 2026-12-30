type Pricing = {
  priceMinor: number;
  discountPercent: number | null;
  saleStartsAt: Date | null;
  saleEndsAt: Date | null;
};

export function productPricing(product: Pricing, now: number) {
  const isOnSale = product.discountPercent !== null
    && (!product.saleStartsAt || product.saleStartsAt.getTime() <= now)
    && (!product.saleEndsAt || product.saleEndsAt.getTime() > now);
  function forVariant(priceMinor: number | null) {
    const regularPriceMinor = priceMinor ?? product.priceMinor;
    const salePriceMinor = isOnSale ? Math.round(regularPriceMinor * (100 - product.discountPercent!) / 100) : null;
    return { regularPriceMinor, salePriceMinor, isOnSale };
  }
  return { isOnSale, forVariant };
}
