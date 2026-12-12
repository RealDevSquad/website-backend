import {
  ERROR_WHILE_CREATING_REQUEST,
  ERROR_WHILE_FETCHING_REQUEST,
  REQUEST_FETCHED_SUCCESSFULLY,
  REQUEST_DOES_NOT_EXIST,
  ERROR_WHILE_UPDATING_REQUEST,
  REQUEST_CREATED_SUCCESSFULLY,
  OPERATION_NOT_ALLOWED
} from "../constants/requests";
import { createImpersonationRequestService, updateImpersonationRequestService, generateImpersonationTokenService, startImpersonationService, stopImpersonationService } from "../services/impersonationRequests";
import { getImpersonationRequestById, getImpersonationRequests } from "../models/impersonationRequests";
import {
  CreateImpersonationRequest,
  CreateImpersonationRequestBody,
  UpdateImpersonationRequest,
  UpdateImpersonationRequestStatusBody,
  ImpersonationRequestResponse,
  GetImpersonationControllerRequest,
  GetImpersonationRequestByIdRequest,
  ImpersonationSessionRequest
} from "../types/impersonationRequest";
import { getPaginatedLink } from "../utils/helper";
import { NextFunction } from "express";
import { userData } from "../types/global";
const logger = require("../utils/logger");

/**
 * Impersonation requests are raised by a superuser on behalf of one member, and
 * they expose that member's reason for needing help. Only a superuser may browse
 * every request; anyone else may only read the requests raised for themselves.
 *
 * @param {{ userData?: userData }} req - request carrying the authenticated user.
 * @returns {boolean} true when the caller holds the SUPERUSER role.
 */
const isSuperUser = (req: { userData?: userData }): boolean =>
  req.userData?.roles?.super_user === true;

/**
 * Controller to handle creation of an impersonation request.
 *
 * @param {CreateImpersonationRequest} req - Express request object with user and body data.
 * @param {ImpersonationRequestResponse} res - Express response object.
 * @param {NextFunction} next - Express next middleware function.
 * @returns {Promise<ImpersonationRequestResponse | void>} Returns the created request or passes error to next middleware.
 */
export const createImpersonationRequestController = async (
  req: CreateImpersonationRequest,
  res: ImpersonationRequestResponse,
  next: NextFunction
): Promise<ImpersonationRequestResponse | void> => {
  try {
    const { createdFor, reason } = req.body as CreateImpersonationRequestBody;
    const userId = req.userData?.id;

    const impersonationRequest = await createImpersonationRequestService({
      createdBy: userId,
      createdFor,
      reason
    });

    return res.status(201).json({
      message: REQUEST_CREATED_SUCCESSFULLY,
      data: {
        ...impersonationRequest
      }
    });
  } catch (error) {
    logger.error(ERROR_WHILE_CREATING_REQUEST, error);
    next(error);
  }
};

/**
 * Controller to fetch an impersonation request by its ID.
 *
 * @param {GetImpersonationRequestByIdRequest} req - Express request object containing `id` parameter.
 * @param {ImpersonationRequestResponse} res - Express response object.
 * @returns {Promise<ImpersonationRequestResponse>} Returns the request if found, or 404 if it doesn't exist.
 */
export const getImpersonationRequestByIdController = async (
  req: GetImpersonationRequestByIdRequest,
  res: ImpersonationRequestResponse
): Promise<ImpersonationRequestResponse> => {
  const id = req.params.id;
  try {
    const request = await getImpersonationRequestById(id);

    if (!request) {
      return res.status(404).json({
        message: REQUEST_DOES_NOT_EXIST,
      });
    }

    if (!isSuperUser(req) && request.createdFor !== req.userData.id) {
      return res.boom.forbidden(OPERATION_NOT_ALLOWED);
    }

    return res.status(200).json({
      message: REQUEST_FETCHED_SUCCESSFULLY,
      data: request,
    });

  } catch (error) {
    logger.error(ERROR_WHILE_FETCHING_REQUEST, error);
    return res.boom.badImplementation(ERROR_WHILE_FETCHING_REQUEST);
  }
};

/**
 * Controller to fetch impersonation requests with optional filtering and pagination.
 *
 * @param {GetImpersonationControllerRequest} req - Express request object containing query parameters.
 * @param {ImpersonationRequestResponse} res - Express response object.
 * @returns {Promise<ImpersonationRequestResponse>} Returns paginated impersonation request data or 204 if none found.
 */
export const getImpersonationRequestsController = async (
  req: GetImpersonationControllerRequest,
  res: ImpersonationRequestResponse
): Promise<ImpersonationRequestResponse> => {
  try {
    const { query } = req;

    // A member may filter by their own id and nobody else's. An explicit foreign
    // createdFor is answered as "nothing for you" rather than silently rewritten
    // to the caller's id, which would return the caller's own rows to a request
    // that asked about someone else.
    if (
      !isSuperUser(req) &&
      query.createdFor !== undefined &&
      query.createdFor !== req.userData.id
    ) {
      return res.status(204).send();
    }

    const filters = isSuperUser(req)
      ? query
      : { ...query, createdBy: undefined, createdFor: req.userData.id };

    const requests = await getImpersonationRequests(filters);
    if (!requests || requests.allRequests.length === 0) {
      return res.status(204).send();
    }

    const { allRequests, next, prev } = requests;
    const count = allRequests.length;

    let nextUrl = null;
    let prevUrl = null;
    if (next) {
      nextUrl = getPaginatedLink({
        endpoint: "/impersonation/requests",
        query,
        cursorKey: "next",
        docId: next,
      });
    }
    if (prev) {
      prevUrl = getPaginatedLink({
        endpoint: "/impersonation/requests",
        query,
        cursorKey: "prev",
        docId: prev,
      });
    }

    return res.status(200).json({
      message: REQUEST_FETCHED_SUCCESSFULLY,
      data: allRequests,
      next: nextUrl,
      prev: prevUrl,
      count,
    });
  } catch (err) {
    logger.error(ERROR_WHILE_FETCHING_REQUEST, err);
    return res.boom.badImplementation(ERROR_WHILE_FETCHING_REQUEST);
  }
};


/**
 * Controller to  Update the status of an impersonation request.
 *
 * @param {UpdateImpersonationRequest} req - Express request with params, body, and user data.
 * @param {ImpersonationRequestResponse} res - Express response object.
 * @param {NextFunction} next - Express middleware `next` function.
 * @returns {Promise<ImpersonationRequestResponse>} Returns updated request data or passes error to `next`.
 */
export const updateImpersonationRequestStatusController = async (
  req: UpdateImpersonationRequest,
  res: ImpersonationRequestResponse,
  next: NextFunction
): Promise<ImpersonationRequestResponse> => {
  try {
    const requestId = req.params.id;
    const lastModifiedBy = req.userData.id;
    const requestBody: UpdateImpersonationRequestStatusBody = req.body;
    
    const { returnMessage, updatedRequest: response } = await updateImpersonationRequestService({
      id: requestId,
      updatePayload: requestBody,
      lastModifiedBy,
    });

    return res.status(200).json({
      message: returnMessage,
      data: {
        ...response,
      },
    });
  } catch (error) {
    logger.error(ERROR_WHILE_UPDATING_REQUEST, error);
    next(error);
  }
};



/**
 * Controller to handle impersonation session actions (START or STOP).
 *
 * @param {ImpersonationSessionRequest} req - Express request object containing user data, query params, and impersonation flag.
 * @param {ImpersonationRequestResponse} res - Express response object used to send the response.
 * @param {NextFunction} next - Express next middleware function for error handling.
 * @returns {Promise<ImpersonationRequestResponse>} Sends a JSON response with updated request data and sets authentication cookies based on action.
 *
 * @throws {Forbidden} If the action is invalid or STOP is requested without an active impersonation session.
 */
export const impersonationController = async (
  req: ImpersonationSessionRequest,
  res: ImpersonationRequestResponse,
  next: NextFunction
): Promise<ImpersonationRequestResponse | void> => {
  const { action } = req.query;
  const requestId = req.params.id;
  const userId = req.userData?.id;
  let authCookie;
  let response;
  try {

    if (action === "START") {
      authCookie = await generateImpersonationTokenService(requestId, action);
      response = await startImpersonationService({ requestId, userId });
    }

    if (action === "STOP") {
      authCookie = await generateImpersonationTokenService(requestId, action);
      response = await stopImpersonationService({ requestId, userId });
    }

    res.clearCookie(authCookie.name);
    res.cookie(authCookie.name, authCookie.value, authCookie.options);

    return res.status(200).json({
      message: response.returnMessage,
      data: response.updatedRequest
    });
  } catch (error) {
    logger.error(`Failed to process impersonation ${action} for requestId=${requestId}, userId=${userId}`, error);
    return next(error);
  }
};
