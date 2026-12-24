const FREE_FROM = 5000;
const PRICE = 490;

export class ShippingCalculator {
  priceFor(cents: number): number {
    return cents >= FREE_FROM ? 0 : PRICE;
  }
}
