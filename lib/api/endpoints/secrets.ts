// Secret reveal (admin + session only).
import { post } from "../client";

export interface RevealedSecret {
  id: string;
  ownerType: string;
  ownerId: string;
  key: string;
  value: string;
}

export const secrets = {
  reveal: (id: string) => post<RevealedSecret>(`/secrets/${id}/reveal`),
};
