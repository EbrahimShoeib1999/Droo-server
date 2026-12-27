import { createParamDecorator, ExecutionContext } from "@nestjs/common";
import { AccessContext } from "./authorization.service.js";

/** Injects the resolved `AccessContext` into a handler parameter. */
export const Access = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AccessContext | undefined => {
    const request = ctx.switchToHttp().getRequest();
    return request.access;
  },
);

export const ACCESS_KEY = "access";
