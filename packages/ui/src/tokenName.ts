/** The name of a token id for a person: `UserService_d6f15683` is `UserService`, `PropertyToken:Api.url_ab37608d` is `Api.url`. */
export function tokenName(id: string): string {
  return id
    .replace(/^[a-f0-9]{6,}_/, '')   // remove leading hash prefix
    .replace(/_[a-f0-9]{6,}$/, '')   // remove trailing hash suffix
    .replace(/^PropertyToken:/, '');
}
