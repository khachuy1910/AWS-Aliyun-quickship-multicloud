import type { Request, Response, NextFunction } from 'express';
import { ListOrdersQuerySchema } from './orders.schema.js';
import { ordersService } from './orders.service.js';
import { sendSuccess, sendList } from '../../common/envelope.js';
import { AppError } from '../../common/errors.js';

export class OrdersController {
  async quote(req: Request, res: Response, next: NextFunction) {
    try {
      const quoteResult = ordersService.quote(req.body);
      return sendSuccess(res, quoteResult, 200);
    } catch (error) {
      return next(error);
    }
  }

  async createOrder(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw AppError.unauthenticated();
      const order = await ordersService.createOrder(req.body, req.user);
      return sendSuccess(res, order, 201);
    } catch (error) {
      return next(error);
    }
  }

  async listOrders(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw AppError.unauthenticated();
      const query = ListOrdersQuerySchema.parse(req.query);
      const { orders, total } = await ordersService.listOrders(query, req.user);
      return sendList(res, orders, { page: query.page, pageSize: query.pageSize, total }, 200);
    } catch (error) {
      return next(error);
    }
  }

  async getOrder(req: Request<{ orderId: string }>,  res: Response, next: NextFunction) {
    try {
      if (!req.user) throw AppError.unauthenticated();
      const order = await ordersService.getOrder(req.params.orderId, req.user);
      return sendSuccess(res, order, 200);
    } catch (error) {
      return next(error);
    }
  }

  async cancelOrder(req: Request<{ orderId: string }>,  res: Response, next: NextFunction) {
    try {
      if (!req.user) throw AppError.unauthenticated();
      const cancelledOrder = await ordersService.cancelOrder(req.params.orderId, req.user);
      return sendSuccess(res, cancelledOrder, 200);
    } catch (error) {
      return next(error);
    }
  }

  async getOrderTimeline(req: Request<{ orderId: string }>,  res: Response, next: NextFunction) {
    try {
      if (!req.user) throw AppError.unauthenticated();
      const timeline = await ordersService.getOrderTimeline(req.params.orderId, req.user);
      return sendSuccess(res, timeline, 200);
    } catch (error) {
      return next(error);
    }
  }

  async getDocumentJob(req: Request<{ orderId: string }>,  res: Response, next: NextFunction) {
    try {
      if (!req.user) throw AppError.unauthenticated();
      const job = await ordersService.getDocumentJob(req.params.orderId, req.user);
      return sendSuccess(res, job, 200);
    } catch (error) {
      return next(error);
    }
  }

  async retryDocument(req: Request<{ orderId: string }>,  res: Response, next: NextFunction) {
    try {
      if (!req.user) throw AppError.unauthenticated();
      const retriedJob = await ordersService.retryDocument(req.params.orderId, req.user);
      return sendSuccess(res, retriedJob, 202);
    } catch (error) {
      return next(error);
    }
  }

  async downloadDocument(req: Request<{ orderId: string }>, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw AppError.unauthenticated();
      res.set('Cache-Control', 'no-store');
      return sendSuccess(res, await ordersService.downloadDocument(req.params.orderId, req.user), 200);
    } catch (error) {
      return next(error);
    }
  }
}

export const ordersController = new OrdersController();
