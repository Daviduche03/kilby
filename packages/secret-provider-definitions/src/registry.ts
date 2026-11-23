import { makeSecretProviderDefinitionRegistry } from "@kilby/secret-provider-core/shared/definition";
import * as OnePassword from "@kilby/secret-provider-onepassword/shared/definition";

export const builtInSecretProviderDefinitions = makeSecretProviderDefinitionRegistry([
  OnePassword.definition,
]);
