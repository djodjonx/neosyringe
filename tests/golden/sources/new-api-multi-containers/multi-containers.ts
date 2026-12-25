import { defineBuilderConfig } from '@djodjonx/neosyringe';

// #region containers
class UserService {
  label(): string {
    return 'users';
  }
}

class ProductService {
  label(): string {
    return 'products';
  }
}

// Two containers in one file. Each call site gets its own generated class, with or without a `name`.
export const userContainer = defineBuilderConfig({
  name: 'UserModule',
  injections: [{ token: UserService }],
});

export const productContainer = defineBuilderConfig({
  // The name is a label for error messages. Two containers of one file cannot share it.
  name: 'ProductModule',
  injections: [{ token: ProductService }],
});
// #endregion containers

export async function run() {
  const result = {
    user: userContainer.resolve(UserService).label(),
    product: productContainer.resolve(ProductService).label(),
    distinctClasses: userContainer.constructor !== productContainer.constructor,
  };
  await userContainer.destroy();
  await productContainer.destroy();
  return result;
}
