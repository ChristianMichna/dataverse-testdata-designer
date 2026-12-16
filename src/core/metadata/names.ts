/**
 * Logical names of tables and columns end up in Web API URLs, so only what Dataverse itself allows
 * gets through: letters, digits and "_", not starting with a digit. Upper case is accepted on purpose (schema names). Plans come from files and from
 * AI agents, so nothing in them may smuggle a query string or a path into a request.
 */
const LOGICAL_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

export const isLogicalName = (name: string): boolean => LOGICAL_NAME.test(name);
